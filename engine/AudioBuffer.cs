using System.Buffers.Binary;
using NAudio.Wave;

static class PcmDecoder
{
    public static float ToStereo(byte[] source, int frames, WaveFormat format, float[] destination)
    {
        var channels = format.Channels;
        var bytes = format.BitsPerSample / 8;
        var encoding = format is WaveFormatExtensible extended
            ? extended.ToStandardWaveFormat().Encoding
            : format.Encoding;
        var peak = 0f;
        for (var frame = 0; frame < frames; frame++)
        {
            var offset = frame * format.BlockAlign;
            float Read(int channel) => ReadSample(source.AsSpan(offset + channel * bytes, bytes), encoding);
            var left = Read(0);
            var right = channels == 1 ? left : Read(1);
            if (channels is 3 or 5 or >= 6)
            {
                var center = Read(2) * 0.7071f;
                left += center;
                right += center;
            }
            if (channels is 4 or 5 or >= 6)
            {
                var surround = channels >= 6 ? 4 : channels - 2;
                left += Read(surround) * 0.7071f;
                right += Read(surround + 1) * 0.7071f;
            }
            if (channels >= 8)
            {
                left += Read(6) * 0.7071f;
                right += Read(7) * 0.7071f;
            }
            peak = Math.Max(peak, Math.Max(Math.Abs(left), Math.Abs(right)));
            destination[frame * 2] = Math.Clamp(left, -1, 1);
            destination[frame * 2 + 1] = Math.Clamp(right, -1, 1);
        }
        return Math.Min(peak, 1);
    }

    private static float ReadSample(ReadOnlySpan<byte> sample, WaveFormatEncoding encoding)
    {
        if (encoding == WaveFormatEncoding.IeeeFloat && sample.Length == 4)
        {
            var value = BinaryPrimitives.ReadSingleLittleEndian(sample);
            return float.IsFinite(value) ? value : 0;
        }
        return sample.Length switch
        {
            1 => (sample[0] - 128) / 128f,
            2 => BinaryPrimitives.ReadInt16LittleEndian(sample) / 32768f,
            3 => ((sample[2] << 24 | sample[1] << 16 | sample[0] << 8) >> 8) / 8388608f,
            4 => BinaryPrimitives.ReadInt32LittleEndian(sample) / 2147483648f,
            _ => 0
        };
    }
}

sealed class DriftBuffer : IWaveProvider
{
    private const int BaseDelayMs = 60;
    private const int MaxDelayMs = 500;
    private readonly object gate = new();
    private readonly float[] ring;
    private readonly int capacity;
    private readonly int sampleRate;
    private long writeFrame;
    private long queuedSince;
    private double readFrame;
    private double averageFill;
    private int target;
    private float level;
    private float currentGain;
    private bool primed;

    public WaveFormat WaveFormat { get; }

    public DriftBuffer(int sampleRate)
    {
        this.sampleRate = sampleRate;
        WaveFormat = WaveFormat.CreateIeeeFloatWaveFormat(sampleRate, 2);
        capacity = sampleRate;
        ring = new float[capacity * 2];
        target = sampleRate * BaseDelayMs / 1000;
    }

    public void SetControls(int volume, int delay)
    {
        lock (gate)
        {
            level = Math.Clamp(volume, 0, 100) / 100f;
            var next = sampleRate * (BaseDelayMs + Math.Clamp(delay, 0, MaxDelayMs)) / 1000;
            if (next != target)
            {
                primed = false;
                currentGain = 0;
                target = next;
                queuedSince = Environment.TickCount64;
            }
        }
    }

    public void Push(float[] stereo, int frames)
    {
        lock (gate)
        {
            if (writeFrame <= readFrame) queuedSince = Environment.TickCount64;
            var first = Math.Max(0, frames - capacity);
            for (var frame = first; frame < frames; frame++)
            {
                var index = (int)((writeFrame + frame) % capacity) * 2;
                ring[index] = stereo[frame * 2];
                ring[index + 1] = stereo[frame * 2 + 1];
            }
            writeFrame += frames;
            if (writeFrame - readFrame > capacity)
            {
                readFrame = writeFrame - capacity;
                primed = false;
                currentGain = 0;
            }
        }
    }

    public int Read(byte[] buffer, int offset, int count)
    {
        var targetBytes = buffer.AsSpan(offset, count);
        targetBytes.Clear();
        lock (gate)
        {
            var requested = count / WaveFormat.BlockAlign;
            if (!primed)
            {
                var queued = writeFrame - readFrame;
                if (queued <= 0) return count;
                if (queued < target + requested + 1 && Environment.TickCount64 - queuedSince < target * 1000L / sampleRate)
                    return count;
                readFrame = Math.Max(readFrame, writeFrame - target - requested - 1);
                averageFill = writeFrame - readFrame;
                primed = true;
            }

            // Small rate corrections keep independent hardware clocks from draining or filling the queue.
            var desiredFill = target + requested + 1;
            averageFill += (writeFrame - readFrame - averageFill) * 0.04;
            var speed = 1 + Math.Clamp((averageFill - desiredFill) / (sampleRate * 3), -0.005, 0.005);
            for (var frame = 0; frame < requested; frame++)
            {
                var position = (long)readFrame;
                if (position >= writeFrame)
                {
                    // Empty buffers are normal when the Windows source becomes idle.
                    readFrame = writeFrame;
                    primed = false;
                    currentGain = 0;
                    break;
                }
                currentGain += Math.Clamp(level - currentGain, -0.005f, 0.005f);
                var available = writeFrame - readFrame;
                var gain = currentGain * (float)Math.Min(1, available / (sampleRate * 0.003));
                var fraction = (float)(readFrame - position);
                var first = (int)(position % capacity) * 2;
                var next = position + 1 < writeFrame ? (first + 2) % ring.Length : first;
                for (var channel = 0; channel < 2; channel++)
                {
                    var sample = ring[first + channel];
                    sample += fraction * (ring[next + channel] - sample);
                    BinaryPrimitives.WriteSingleLittleEndian(targetBytes[(frame * 8 + channel * 4)..], sample * gain);
                }
                readFrame += speed;
            }
        }
        return count;
    }
}
