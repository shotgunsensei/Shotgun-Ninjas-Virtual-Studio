import { useRef, useState } from "react";

const sha = "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec";
const model = "https://github.com/spotify/basic-pitch/blob/fa5997af0a8210982619003269994a1be25eddf3/basic_pitch/saved_models/icassp_2022/nmp.onnx";

export function ProducerModels() {
  const [message, setMessage] = useState("");
  const revision = useRef(0);
  async function check(file?: File) {
    const id = ++revision.current;
    setMessage("");
    if (!file) return;
    if (file.size !== 230444) return setMessage("Wrong size. Choose the reviewed Basic Pitch model.");
    try {
      const hash = await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
      if (revision.current === id) setMessage(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("") === sha
        ? "Matches the reviewed model. Use the local tool for inference." : "Checksum mismatch. Do not use this model.");
    } catch { setMessage("This browser cannot verify the file."); }
  }

  return <details className="np-block">
    <summary>Local audio tools and model check</summary>
    <p>Optional desktop tool. No automatic downloads, credentials or uploads. Recordings stay on your computer. Run the tool on a WAV copy and import the results to compare or edit.</p>
    <p>Requires 64-bit Python with NumPy, SciPy and SoundFile. Transcription also uses ONNX Runtime CPU. No GPU required. Allow room for two 24-bit WAVs. Check your computer before processing.</p>
    <a href={import.meta.env.BASE_URL+"producer-audio.py"} download="producer-audio.py">Download local Python tool (under 16 KiB)</a>
    <p>Run <code>python producer-audio.py status</code> to inspect CPU, free space and dependencies.</p>
    <p><code>python producer-audio.py separate mix.wav</code> produces harmonic and percussive estimates. It cannot isolate vocals. Use <code>denoise</code> for steady hiss only when the first half second is noise alone.</p>
    <p>For isolated single-sample clicks, run <code>python producer-audio.py declick mix.wav</code>. Compare the separate copy with your original. Sharp percussion may also be affected.</p>
    <p>Optional polyphonic MIDI estimates use <a href={model} target="_blank" rel="noreferrer">Spotify Basic Pitch ONNX</a> (230,444 bytes). Supply your own authorized copy. Check its identity here before use.</p>
    <label>Verify local ONNX file<input type="file" accept=".onnx" onChange={e=>void check(e.target.files?.[0])}/></label>
    <p role="status">{message}</p>
    <p><code>python producer-audio.py transcribe mix.wav --model nmp.onnx --bpm 120</code></p>
    <p>Match your project tempo. Review extra, missed and short notes in the piano roll. Remove the model file to uninstall. Studio keeps no copy.</p>
  </details>;
}
