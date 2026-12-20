# Soundwave

Soundwave mirrors the Windows default playback device to other connected Windows playback devices. The audio engine uses WASAPI in shared mode and runs locally. It keeps short buffers in memory and never writes audio to disk.

## Install on Windows

Download **Soundwave Setup** from this repository's Releases page. Use **x64** for Intel or AMD PCs and **arm64** for Windows on ARM. The installer includes the desktop runtime and self-contained audio engine. Node.js and the .NET SDK are needed only to build from source. Release installers are unsigned.

### Give every output adjustable timing

1. Open Soundwave and use **Sync all outputs** in the sidebar. If **Get VB-CABLE** appears, download the official package from VB-Audio, extract its files, run its 64-bit setup as administrator, and restart Windows. VB-CABLE is installed and licensed separately by VB-Audio.
2. Open **Sound settings** and select **CABLE Input (VB-Audio Virtual Cable)** as your Windows output.
3. In Soundwave, select your physical playback devices and click **Start mirroring**. Expand an output to adjust its delay if it plays ahead of another.
4. To add Bluetooth, use **Pair a device**, then enable the new playback device in Soundwave. If Windows changes the default output when pairing, select **CABLE Input** again.

While CABLE Input is the Windows default, keep Soundwave running to hear audio through the selected devices. To return to normal direct playback, choose your speakers or headphones in Windows Sound settings. Removing Soundwave leaves separately installed audio drivers available.

## Play through multiple devices

1. Open Soundwave from Start, or use `Launch Soundwave.cmd` when building from source.
2. Play audio through the Windows default output shown as **Source**.
3. Select the monitor, USB headphones, or any other listed devices and click **Start mirroring**.
4. Expand an output with its chevron to adjust volume or add up to 500 ms of delay. When two mirrored devices echo, add delay to the one you hear first.

Pair Bluetooth devices in Windows before selecting them in Soundwave. If Windows switches the default output when you pair a headset, use Windows Sound settings to choose the desired source, then start mirroring again. Apps assigned to a different device need to be routed to the source in Windows Volume Mixer.

The default hardware output plays directly, so Soundwave cannot delay it. For adjustable timing on every physical output, set an existing virtual playback endpoint supported by WASAPI loopback as the Windows default, then select all the physical devices in Soundwave. Equal timing depends on the latency of each device and the output driver. Bluetooth latency can also vary during playback.

## Build

On Windows, install Node.js 22.12 or later and the .NET 10 SDK, then run:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

The build also recognizes an SDK at `%LOCALAPPDATA%\Soundwave\dotnet`. The published audio engine is self-contained.

Run `npm.cmd run package:win` on Windows to build both installers in `release`. Pass `-- x64` or `-- arm64` to build only one.

## Contributing

Open an issue or pull request. For playback reports, include your Windows version, output device types, expected behavior, and steps to reproduce the issue.

Soundwave is available under the [MIT License](LICENSE). Bundled components retain their own [license notices](build/licenses).
