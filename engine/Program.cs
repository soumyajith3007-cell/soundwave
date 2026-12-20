using System.Text;
using System.Text.Json;
using NAudio.CoreAudioApi;
using NAudio.Wave;

Console.InputEncoding = Encoding.UTF8;
Console.OutputEncoding = new UTF8Encoding(false);
var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
using var engine = new AudioEngine();
while (Console.ReadLine() is { } line)
{
    Request? request = null;
    try
    {
        request = JsonSerializer.Deserialize<Request>(line, json) ?? throw new ArgumentException("Empty request.");
        var result = request.Command switch
        {
            "status" => engine.Status(),
            "start" => engine.Start(request.Outputs ?? []),
            "configure" => engine.Configure(request.Outputs ?? []),
            "stop" => engine.Stop(),
            _ => throw new ArgumentException("Unknown command.")
        };
        Console.WriteLine(JsonSerializer.Serialize(new { request.Id, result }, json));
    }
    catch (Exception error)
    {
        Console.WriteLine(JsonSerializer.Serialize(new { id = request?.Id, error = error.Message }, json));
    }
}

record Request(int Id, string Command, OutputSettings[]? Outputs);
record OutputSettings(string Id, int Volume, int Delay);
record Device(string Id, string Name);

sealed class AudioEngine : IDisposable
{
    private readonly MMDeviceEnumerator enumerator = new();
    private readonly Dictionary<string, OutputRoute> outputs = new();
    private readonly Dictionary<string, string> failures = new();
    private volatile OutputRoute[] renderTargets = [];
    private MMDevice? source;
    private WasapiLoopbackCapture? capture;
    private bool running;
    private volatile string? captureError;
    private string? notice;
    private float peak;
    private long lastCapture;
    private float[] samples = [];

    public object Status()
    {
        using var current = DefaultEndpoint();
        var devices = new List<Device>();
        foreach (var device in enumerator.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
        {
            using (device) devices.Add(new Device(device.ID, device.FriendlyName));
        }

        if (running && current?.ID != source?.ID)
        {
            StopAudio();
            notice = "The Windows default output changed. Start again to use the new source.";
        }
        else if (running && captureError is { } error)
        {
            StopAudio();
            notice = error;
        }

        foreach (var (id, route) in outputs.ToArray())
        {
            if (route.Error is not null || devices.All(device => device.Id != id))
            {
                failures[id] = route.Error ?? "Device disconnected.";
                outputs.Remove(id);
                renderTargets = outputs.Values.ToArray();
                route.Dispose();
            }
        }

        var livePeak = Environment.TickCount64 - Interlocked.Read(ref lastCapture) < 300
            ? Volatile.Read(ref peak)
            : 0;
        return new
        {
            devices,
            defaultId = current?.ID,
            running,
            peak = running ? livePeak : 0,
            active = outputs.Keys.ToArray(),
            failures,
            notice
        };
    }

    public object Start(OutputSettings[] settings)
    {
        StopAudio();
        notice = null;
        captureError = null;
        Volatile.Write(ref peak, 0);
        Interlocked.Exchange(ref lastCapture, 0);
        try
        {
            source = DefaultEndpoint() ?? throw new InvalidOperationException("Select a default sound output in Windows first.");
            capture = new WasapiLoopbackCapture(source);
            capture.DataAvailable += OnAudio;
            capture.RecordingStopped += CaptureStopped;
            running = true;
            SetOutputs(settings);
            if (outputs.Count == 0)
            {
                throw new InvalidOperationException(failures.Values.FirstOrDefault() ?? "Select at least one additional output.");
            }
            capture.StartRecording();
        }
        catch
        {
            StopAudio();
            throw;
        }
        return Status();
    }

    public object Configure(OutputSettings[] settings)
    {
        Status();
        if (running) SetOutputs(settings);
        return Status();
    }

    public object Stop()
    {
        StopAudio();
        notice = null;
        return Status();
    }

    private MMDevice? DefaultEndpoint() =>
        enumerator.HasDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)
            ? enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)
            : null;

    private void SetOutputs(OutputSettings[] settings)
    {
        failures.Clear();
        var desired = settings.Where(item => item.Id != source!.ID)
            .DistinctBy(item => item.Id).ToDictionary(item => item.Id);
        foreach (var id in outputs.Keys.Where(id => !desired.ContainsKey(id)).ToArray())
        {
            var route = outputs[id];
            outputs.Remove(id);
            renderTargets = outputs.Values.ToArray();
            route.Dispose();
        }
        foreach (var (id, setting) in desired)
        {
            try
            {
                if (!outputs.TryGetValue(id, out var route))
                {
                    route = new OutputRoute(enumerator.GetDevice(id), capture!.WaveFormat.SampleRate, setting);
                    outputs.Add(id, route);
                }
                else route.Apply(setting);
            }
            catch (Exception error)
            {
                failures[id] = error.Message;
            }
        }
        renderTargets = outputs.Values.ToArray();
    }

    private void OnAudio(object? sender, WaveInEventArgs audio)
    {
        var format = ((WasapiLoopbackCapture)sender!).WaveFormat;
        var frames = audio.BytesRecorded / format.BlockAlign;
        if (frames == 0) return;
        if (samples.Length < frames * 2) samples = new float[frames * 2];
        var level = PcmDecoder.ToStereo(audio.Buffer, frames, format, samples);
        Volatile.Write(ref peak, level);
        Interlocked.Exchange(ref lastCapture, Environment.TickCount64);
        foreach (var target in renderTargets) target.Buffer.Push(samples, frames);
    }

    private void CaptureStopped(object? sender, StoppedEventArgs args)
    {
        captureError = args.Exception?.Message ?? "Windows stopped the audio capture.";
    }

    private void StopAudio()
    {
        running = false;
        renderTargets = [];
        if (capture is not null)
        {
            capture.DataAvailable -= OnAudio;
            capture.RecordingStopped -= CaptureStopped;
            capture.Dispose();
            capture = null;
        }
        foreach (var route in outputs.Values) route.Dispose();
        outputs.Clear();
        failures.Clear();
        source?.Dispose();
        source = null;
    }

    public void Dispose()
    {
        StopAudio();
        enumerator.Dispose();
    }
}

sealed class OutputRoute : IDisposable
{
    private readonly MMDevice endpoint;
    private readonly WasapiOut renderer;
    public DriftBuffer Buffer { get; }
    public string? Error => Volatile.Read(ref playbackError);
    private string? playbackError;

    public OutputRoute(MMDevice endpoint, int sampleRate, OutputSettings settings)
    {
        this.endpoint = endpoint;
        Buffer = new DriftBuffer(sampleRate);
        Apply(settings);
        WasapiOut? output = null;
        try
        {
            output = new WasapiOut(endpoint, AudioClientShareMode.Shared, true, 30);
            output.PlaybackStopped += OnStopped;
            output.Init(Buffer);
            output.Play();
            renderer = output;
        }
        catch
        {
            output?.Dispose();
            endpoint.Dispose();
            throw;
        }
    }

    private void OnStopped(object? sender, StoppedEventArgs args) =>
        Volatile.Write(ref playbackError, args.Exception?.Message ?? "Windows stopped playback.");

    public void Apply(OutputSettings settings) => Buffer.SetControls(settings.Volume, settings.Delay);

    public void Dispose()
    {
        renderer.PlaybackStopped -= OnStopped;
        renderer.Dispose();
        endpoint.Dispose();
    }
}
