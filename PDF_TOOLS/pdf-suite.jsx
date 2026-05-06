import { useState, useRef, useCallback, useEffect } from "react";

const API = "http://localhost:5050";

const TOOLS = [
  { id: "merge", icon: "⊕", label: "Merge PDF", desc: "Combine multiple PDFs into one", color: "#e63946", category: "organize" },
  { id: "split", icon: "✂", label: "Split PDF", desc: "Separate pages into individual files", color: "#457b9d", category: "organize" },
  { id: "reorder", icon: "⇅", label: "Reorder Pages", desc: "Drag to rearrange page order", color: "#2a9d8f", category: "organize" },
  { id: "remove", icon: "⊗", label: "Remove Pages", desc: "Delete specific pages from PDF", color: "#e76f51", category: "organize" },
  { id: "rotate", icon: "↻", label: "Rotate PDF", desc: "Rotate pages to any angle", color: "#f4a261", category: "organize" },
  { id: "compress", icon: "⊡", label: "Compress PDF", desc: "Reduce file size", color: "#8338ec", category: "optimize" },
  { id: "protect", icon: "⚿", label: "Protect PDF", desc: "Add password protection", color: "#023047", category: "security" },
  { id: "unlock", icon: "⚷", label: "Unlock PDF", desc: "Remove password from PDF", color: "#219ebc", category: "security" },
  { id: "watermark", icon: "◈", label: "Watermark", desc: "Add text watermark to all pages", color: "#606c38", category: "optimize" },
  { id: "docx-to-pdf", icon: "W→P", label: "Word to PDF", desc: "Convert DOCX to PDF", color: "#2b4590", category: "convert" },
  { id: "excel-to-pdf", icon: "X→P", label: "Excel to PDF", desc: "Convert XLSX to PDF", color: "#217346", category: "convert" },
  { id: "pdf-to-docx", icon: "P→W", label: "PDF to Word", desc: "Convert PDF to DOCX", color: "#c1121f", category: "convert" },
];

const CATEGORIES = {
  organize: { label: "Organize", color: "#e63946" },
  optimize: { label: "Optimize", color: "#8338ec" },
  security: { label: "Security", color: "#023047" },
  convert: { label: "Convert", color: "#2b4590" },
};

function fileToB64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function downloadB64(b64, filename, mime = "application/pdf") {
  const a = document.createElement("a");
  a.href = `data:${mime};base64,${b64}`;
  a.download = filename;
  a.click();
}

function FileDrop({ onFiles, accept, multiple = false, label = "Drop files here or click to upload" }) {
  const [drag, setDrag] = useState(false);
  const ref = useRef();
  return (
    <div
      style={{
        border: `2px dashed ${drag ? "#e63946" : "#444"}`,
        borderRadius: 16, padding: "48px 32px", textAlign: "center",
        cursor: "pointer", background: drag ? "rgba(230,57,70,0.06)" : "rgba(255,255,255,0.03)",
        transition: "all 0.2s", userSelect: "none"
      }}
      onDragOver={e => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); onFiles([...e.dataTransfer.files]); }}
      onClick={() => ref.current.click()}
    >
      <input ref={ref} type="file" style={{ display: "none" }} accept={accept} multiple={multiple}
        onChange={e => onFiles([...e.target.files])} />
      <div style={{ fontSize: 48, marginBottom: 12 }}>📂</div>
      <div style={{ color: "#ccc", fontFamily: "Syne, sans-serif", fontSize: 16 }}>{label}</div>
      <div style={{ color: "#666", fontSize: 13, marginTop: 8 }}>or drag & drop</div>
    </div>
  );
}

function StatusBadge({ status, message }) {
  const colors = { idle: "#666", loading: "#f4a261", success: "#2a9d8f", error: "#e63946" };
  return (
    <div style={{
      display: "inline-flex", alignItems: "center", gap: 8,
      padding: "8px 16px", borderRadius: 100,
      background: colors[status] + "22", border: `1px solid ${colors[status]}44`,
      color: colors[status], fontSize: 14, fontFamily: "DM Mono, monospace"
    }}>
      {status === "loading" && <span style={{ animation: "spin 1s linear infinite", display: "inline-block" }}>⟳</span>}
      {status === "success" && "✓"} {status === "error" && "✗"} {message}
    </div>
  );
}

// ─── TOOL VIEWS ──────────────────────────────────────────────────────────────

function MergeTool() {
  const [files, setFiles] = useState([]);
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });

  const addFiles = async (newFiles) => {
    const pdfs = newFiles.filter(f => f.type === "application/pdf" || f.name.endsWith(".pdf"));
    const entries = await Promise.all(pdfs.map(async f => ({ name: f.name, b64: await fileToB64(f), size: f.size })));
    setFiles(prev => [...prev, ...entries]);
  };

  const merge = async () => {
    if (files.length < 2) return;
    setStatus({ status: "loading", message: "Merging PDFs…" });
    try {
      const res = await fetch(`${API}/merge`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: files.map(f => f.b64) })
      });
      const data = await res.json();
      downloadB64(data.result, "merged.pdf");
      setStatus({ status: "success", message: "Merged & downloaded!" });
    } catch (e) {
      setStatus({ status: "error", message: e.message });
    }
  };

  return (
    <div>
      <FileDrop onFiles={addFiles} accept=".pdf" multiple label="Drop PDF files to merge" />
      {files.length > 0 && (
        <div style={{ marginTop: 20 }}>
          {files.map((f, i) => (
            <div key={i} style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "12px 16px", background: "rgba(255,255,255,0.05)",
              borderRadius: 8, marginBottom: 8, fontFamily: "DM Mono, monospace", fontSize: 13
            }}>
              <span>📄 {f.name}</span>
              <span style={{ color: "#888" }}>{(f.size / 1024).toFixed(1)} KB</span>
              <button onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))}
                style={{ background: "none", border: "none", color: "#e63946", cursor: "pointer", fontSize: 18 }}>×</button>
            </div>
          ))}
          <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={merge} disabled={files.length < 2} style={{
              padding: "12px 32px", background: "#e63946", color: "#fff",
              border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif",
              fontSize: 15, fontWeight: 700
            }}>Merge {files.length} PDFs</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

function SplitTool() {
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState("all");
  const [ranges, setRanges] = useState([{ start: 1, end: 1 }]);
  const [pageCount, setPageCount] = useState(0);
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });

  const loadFile = async ([f]) => {
    const b64 = await fileToB64(f);
    setFile({ name: f.name, b64 });
    const res = await fetch(`${API}/info`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: b64 }) });
    const data = await res.json();
    setPageCount(data.pages);
    setRanges([{ start: 1, end: data.pages }]);
  };

  const split = async () => {
    setStatus({ status: "loading", message: "Splitting…" });
    try {
      const body = mode === "all" ? { file: file.b64, mode: "all" } : { file: file.b64, mode: "ranges", ranges };
      const res = await fetch(`${API}/split`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (data.results.length === 1) {
        downloadB64(data.results[0].data, data.results[0].filename);
      } else {
        for (const r of data.results) { downloadB64(r.data, r.filename); await new Promise(res => setTimeout(res, 200)); }
      }
      setStatus({ status: "success", message: `Downloaded ${data.results.length} file(s)!` });
    } catch (e) { setStatus({ status: "error", message: e.message }); }
  };

  return (
    <div>
      {!file ? <FileDrop onFiles={loadFile} accept=".pdf" label="Drop a PDF to split" /> : (
        <div>
          <div style={{ padding: "12px 16px", background: "rgba(255,255,255,0.05)", borderRadius: 8, fontFamily: "DM Mono, monospace", fontSize: 13, display: "flex", justifyContent: "space-between" }}>
            <span>📄 {file.name}</span><span style={{ color: "#888" }}>{pageCount} pages</span>
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 12 }}>
            {["all", "ranges"].map(m => (
              <button key={m} onClick={() => setMode(m)} style={{
                padding: "8px 20px", borderRadius: 8, border: `2px solid ${mode === m ? "#457b9d" : "#444"}`,
                background: mode === m ? "#457b9d22" : "transparent", color: mode === m ? "#74b8d4" : "#888",
                cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 14
              }}>{m === "all" ? "All Pages" : "Custom Ranges"}</button>
            ))}
          </div>
          {mode === "ranges" && (
            <div style={{ marginTop: 16 }}>
              {ranges.map((r, i) => (
                <div key={i} style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}>
                  <span style={{ color: "#888", fontSize: 13, width: 60 }}>Pages</span>
                  <input type="number" value={r.start} min={1} max={pageCount}
                    onChange={e => setRanges(prev => prev.map((x, j) => j === i ? { ...x, start: +e.target.value } : x))}
                    style={{ width: 70, padding: "8px", borderRadius: 6, border: "1px solid #444", background: "#1a1a2e", color: "#fff", textAlign: "center" }} />
                  <span style={{ color: "#666" }}>to</span>
                  <input type="number" value={r.end} min={1} max={pageCount}
                    onChange={e => setRanges(prev => prev.map((x, j) => j === i ? { ...x, end: +e.target.value } : x))}
                    style={{ width: 70, padding: "8px", borderRadius: 6, border: "1px solid #444", background: "#1a1a2e", color: "#fff", textAlign: "center" }} />
                  {ranges.length > 1 && <button onClick={() => setRanges(prev => prev.filter((_, j) => j !== i))}
                    style={{ background: "none", border: "none", color: "#e63946", cursor: "pointer", fontSize: 18 }}>×</button>}
                </div>
              ))}
              <button onClick={() => setRanges(prev => [...prev, { start: 1, end: pageCount }])}
                style={{ marginTop: 8, padding: "6px 16px", borderRadius: 6, border: "1px dashed #457b9d", background: "transparent", color: "#74b8d4", cursor: "pointer", fontSize: 13 }}>+ Add Range</button>
            </div>
          )}
          <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={split} style={{ padding: "12px 32px", background: "#457b9d", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 15, fontWeight: 700 }}>Split PDF</button>
            <button onClick={() => setFile(null)} style={{ padding: "12px 20px", background: "transparent", color: "#888", border: "1px solid #444", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>Change File</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

function ReorderTool() {
  const [file, setFile] = useState(null);
  const [pages, setPages] = useState([]);
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });
  const [dragging, setDragging] = useState(null);

  const loadFile = async ([f]) => {
    const b64 = await fileToB64(f);
    const res = await fetch(`${API}/info`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: b64 }) });
    const data = await res.json();
    setFile({ name: f.name, b64 });
    setPages(Array.from({ length: data.pages }, (_, i) => i));
  };

  const onDragStart = (i) => setDragging(i);
  const onDragOver = (e, i) => {
    e.preventDefault();
    if (dragging === null || dragging === i) return;
    const newPages = [...pages];
    const item = newPages.splice(dragging, 1)[0];
    newPages.splice(i, 0, item);
    setPages(newPages);
    setDragging(i);
  };

  const save = async () => {
    setStatus({ status: "loading", message: "Reordering…" });
    try {
      const res = await fetch(`${API}/reorder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: file.b64, order: pages }) });
      const data = await res.json();
      downloadB64(data.result, "reordered.pdf");
      setStatus({ status: "success", message: "Reordered & downloaded!" });
    } catch (e) { setStatus({ status: "error", message: e.message }); }
  };

  return (
    <div>
      {!file ? <FileDrop onFiles={loadFile} accept=".pdf" label="Drop a PDF to reorder pages" /> : (
        <div>
          <p style={{ color: "#888", fontSize: 14, marginBottom: 16 }}>Drag pages to reorder them:</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {pages.map((origIdx, i) => (
              <div key={`${origIdx}-${i}`} draggable
                onDragStart={() => onDragStart(i)}
                onDragOver={e => onDragOver(e, i)}
                onDragEnd={() => setDragging(null)}
                style={{
                  width: 80, height: 100, background: dragging === i ? "#2a9d8f22" : "rgba(255,255,255,0.07)",
                  border: `2px solid ${dragging === i ? "#2a9d8f" : "#333"}`,
                  borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center",
                  justifyContent: "center", cursor: "grab", userSelect: "none", transition: "all 0.15s"
                }}>
                <div style={{ fontSize: 28 }}>📄</div>
                <div style={{ fontSize: 12, color: "#888", marginTop: 4, fontFamily: "DM Mono, monospace" }}>p.{origIdx + 1}</div>
                <div style={{ fontSize: 11, color: "#555" }}>→ {i + 1}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={save} style={{ padding: "12px 32px", background: "#2a9d8f", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 15, fontWeight: 700 }}>Save Reordered PDF</button>
            <button onClick={() => setFile(null)} style={{ padding: "12px 20px", background: "transparent", color: "#888", border: "1px solid #444", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>Change File</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

function RemoveTool() {
  const [file, setFile] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [selected, setSelected] = useState(new Set());
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });

  const loadFile = async ([f]) => {
    const b64 = await fileToB64(f);
    const res = await fetch(`${API}/info`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: b64 }) });
    const data = await res.json();
    setFile({ name: f.name, b64 }); setPageCount(data.pages); setSelected(new Set());
  };

  const toggle = (i) => setSelected(prev => { const s = new Set(prev); s.has(i) ? s.delete(i) : s.add(i); return s; });

  const remove = async () => {
    setStatus({ status: "loading", message: "Removing pages…" });
    try {
      const res = await fetch(`${API}/remove`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: file.b64, pages: [...selected] }) });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      downloadB64(data.result, "modified.pdf");
      setStatus({ status: "success", message: `Removed ${selected.size} page(s)!` });
    } catch (e) { setStatus({ status: "error", message: e.message }); }
  };

  return (
    <div>
      {!file ? <FileDrop onFiles={loadFile} accept=".pdf" label="Drop a PDF to remove pages" /> : (
        <div>
          <p style={{ color: "#888", fontSize: 14, marginBottom: 16 }}>Click pages to mark for removal:</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {Array.from({ length: pageCount }, (_, i) => (
              <div key={i} onClick={() => toggle(i)} style={{
                width: 80, height: 100, background: selected.has(i) ? "#e6394622" : "rgba(255,255,255,0.07)",
                border: `2px solid ${selected.has(i) ? "#e63946" : "#333"}`,
                borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center",
                justifyContent: "center", cursor: "pointer", userSelect: "none", transition: "all 0.15s"
              }}>
                <div style={{ fontSize: 28 }}>{selected.has(i) ? "🗑" : "📄"}</div>
                <div style={{ fontSize: 12, color: selected.has(i) ? "#e63946" : "#888", marginTop: 4, fontFamily: "DM Mono, monospace" }}>p.{i + 1}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={remove} disabled={selected.size === 0 || selected.size === pageCount} style={{ padding: "12px 32px", background: "#e76f51", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 15, fontWeight: 700 }}>Remove {selected.size} Page(s)</button>
            <button onClick={() => setFile(null)} style={{ padding: "12px 20px", background: "transparent", color: "#888", border: "1px solid #444", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>Change File</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

function RotateTool() {
  const [file, setFile] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [rotations, setRotations] = useState({});
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });

  const loadFile = async ([f]) => {
    const b64 = await fileToB64(f);
    const res = await fetch(`${API}/info`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: b64 }) });
    const data = await res.json();
    setFile({ name: f.name, b64 }); setPageCount(data.pages); setRotations({});
  };

  const rotate = (i, deg) => setRotations(prev => ({ ...prev, [i]: ((prev[i] || 0) + deg + 360) % 360 }));
  const rotateAll = (deg) => {
    const r = {};
    for (let i = 0; i < pageCount; i++) r[i] = ((rotations[i] || 0) + deg + 360) % 360;
    setRotations(r);
  };

  const save = async () => {
    setStatus({ status: "loading", message: "Rotating…" });
    try {
      const res = await fetch(`${API}/rotate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: file.b64, rotations }) });
      const data = await res.json();
      downloadB64(data.result, "rotated.pdf");
      setStatus({ status: "success", message: "Rotated & downloaded!" });
    } catch (e) { setStatus({ status: "error", message: e.message }); }
  };

  return (
    <div>
      {!file ? <FileDrop onFiles={loadFile} accept=".pdf" label="Drop a PDF to rotate pages" /> : (
        <div>
          <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
            <button onClick={() => rotateAll(90)} style={{ padding: "8px 16px", background: "#f4a26122", border: "1px solid #f4a261", color: "#f4a261", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>↻ All +90°</button>
            <button onClick={() => rotateAll(-90)} style={{ padding: "8px 16px", background: "#f4a26122", border: "1px solid #f4a261", color: "#f4a261", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>↺ All −90°</button>
            <button onClick={() => rotateAll(180)} style={{ padding: "8px 16px", background: "#f4a26122", border: "1px solid #f4a261", color: "#f4a261", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>⇄ All 180°</button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            {Array.from({ length: pageCount }, (_, i) => {
              const deg = rotations[i] || 0;
              return (
                <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                  <div style={{
                    width: 80, height: 100, background: "rgba(255,255,255,0.07)", border: "2px solid #333",
                    borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center"
                  }}>
                    <div style={{ fontSize: 28, transform: `rotate(${deg}deg)`, transition: "transform 0.3s" }}>📄</div>
                    <div style={{ fontSize: 11, color: "#888", marginTop: 4, fontFamily: "DM Mono, monospace" }}>p.{i + 1}</div>
                    {deg > 0 && <div style={{ fontSize: 10, color: "#f4a261" }}>{deg}°</div>}
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button onClick={() => rotate(i, -90)} style={{ padding: "4px 8px", background: "#333", border: "none", color: "#fff", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>↺</button>
                    <button onClick={() => rotate(i, 90)} style={{ padding: "4px 8px", background: "#333", border: "none", color: "#fff", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>↻</button>
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={save} style={{ padding: "12px 32px", background: "#f4a261", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 15, fontWeight: 700 }}>Save Rotated PDF</button>
            <button onClick={() => setFile(null)} style={{ padding: "12px 20px", background: "transparent", color: "#888", border: "1px solid #444", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>Change File</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

function SimplePdfTool({ endpoint, color, btnLabel, accept = ".pdf", passwordField, textField }) {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState("");
  const [watermarkText, setWatermarkText] = useState("CONFIDENTIAL");
  const [status, setStatus] = useState({ status: "idle", message: "Ready" });

  const loadFile = async ([f]) => { setFile({ name: f.name, b64: await fileToB64(f), size: f.size }); };

  const run = async () => {
    setStatus({ status: "loading", message: "Processing…" });
    try {
      const body = { file: file.b64 };
      if (passwordField) body.password = password;
      if (textField) body.text = watermarkText;
      const res = await fetch(`${API}/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const mime = data.filename.endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf";
      downloadB64(data.result, data.filename, mime);
      setStatus({ status: "success", message: `Done! Downloaded ${data.filename}` });
    } catch (e) { setStatus({ status: "error", message: e.message }); }
  };

  return (
    <div>
      {!file ? <FileDrop onFiles={loadFile} accept={accept} label={`Drop ${accept.replace(".", "").toUpperCase()} file here`} /> : (
        <div>
          <div style={{ padding: "12px 16px", background: "rgba(255,255,255,0.05)", borderRadius: 8, fontFamily: "DM Mono, monospace", fontSize: 13, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>📄 {file.name}</span>
            <span style={{ color: "#888" }}>{(file.size / 1024).toFixed(1)} KB</span>
          </div>
          {passwordField && (
            <input type="password" placeholder="Enter password" value={password} onChange={e => setPassword(e.target.value)}
              style={{ marginTop: 16, width: "100%", padding: "12px 16px", borderRadius: 8, border: "1px solid #444", background: "#0d0d1a", color: "#fff", fontSize: 15, boxSizing: "border-box" }} />
          )}
          {textField && (
            <input type="text" placeholder="Watermark text" value={watermarkText} onChange={e => setWatermarkText(e.target.value)}
              style={{ marginTop: 16, width: "100%", padding: "12px 16px", borderRadius: 8, border: "1px solid #444", background: "#0d0d1a", color: "#fff", fontSize: 15, boxSizing: "border-box" }} />
          )}
          <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
            <button onClick={run} style={{ padding: "12px 32px", background: color, color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontFamily: "Syne, sans-serif", fontSize: 15, fontWeight: 700 }}>{btnLabel}</button>
            <button onClick={() => setFile(null)} style={{ padding: "12px 20px", background: "transparent", color: "#888", border: "1px solid #444", borderRadius: 8, cursor: "pointer", fontSize: 14 }}>Change File</button>
            <StatusBadge {...status} />
          </div>
        </div>
      )}
    </div>
  );
}

const TOOL_COMPONENTS = {
  merge: () => <MergeTool />,
  split: () => <SplitTool />,
  reorder: () => <ReorderTool />,
  remove: () => <RemoveTool />,
  rotate: () => <RotateTool />,
  compress: () => <SimplePdfTool endpoint="compress" color="#8338ec" btnLabel="Compress PDF" />,
  protect: () => <SimplePdfTool endpoint="protect" color="#023047" btnLabel="Protect PDF" passwordField />,
  unlock: () => <SimplePdfTool endpoint="unlock" color="#219ebc" btnLabel="Unlock PDF" passwordField />,
  watermark: () => <SimplePdfTool endpoint="watermark" color="#606c38" btnLabel="Add Watermark" textField />,
  "docx-to-pdf": () => <SimplePdfTool endpoint="docx-to-pdf" color="#2b4590" btnLabel="Convert to PDF" accept=".docx" />,
  "excel-to-pdf": () => <SimplePdfTool endpoint="excel-to-pdf" color="#217346" btnLabel="Convert to PDF" accept=".xlsx,.xls" />,
  "pdf-to-docx": () => <SimplePdfTool endpoint="pdf-to-docx" color="#c1121f" btnLabel="Convert to Word" />,
};

// ─── MAIN APP ─────────────────────────────────────────────────────────────────

export default function App() {
  const [activeTool, setActiveTool] = useState(null);
  const [serverOk, setServerOk] = useState(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch(`${API}/health`).then(r => r.json()).then(() => setServerOk(true)).catch(() => setServerOk(false));
  }, []);

  const filtered = TOOLS.filter(t =>
    t.label.toLowerCase().includes(search.toLowerCase()) ||
    t.desc.toLowerCase().includes(search.toLowerCase())
  );

  const tool = activeTool ? TOOLS.find(t => t.id === activeTool) : null;
  const ToolView = activeTool ? TOOL_COMPONENTS[activeTool] : null;

  return (
    <div style={{
      minHeight: "100vh", background: "#080810",
      fontFamily: "'DM Sans', sans-serif", color: "#f0f0f0"
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Syne:wght@700;800&family=DM+Sans:wght@400;500&family=DM+Mono&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity:0; transform:translateY(16px); } to { opacity:1; transform:translateY(0); } }
        ::-webkit-scrollbar { width: 6px; } ::-webkit-scrollbar-track { background: #111; } ::-webkit-scrollbar-thumb { background: #333; border-radius: 3px; }
        button:hover { opacity: 0.88; }
        .tool-card:hover { transform: translateY(-3px) !important; box-shadow: 0 12px 40px rgba(0,0,0,0.5) !important; }
      `}</style>

      {/* Header */}
      <div style={{ background: "rgba(255,255,255,0.03)", borderBottom: "1px solid rgba(255,255,255,0.06)", padding: "0 40px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", height: 64, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }} onClick={() => setActiveTool(null)}>
            <div style={{ width: 36, height: 36, background: "linear-gradient(135deg, #e63946, #c1121f)", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>⬡</div>
            <div>
              <div style={{ fontFamily: "Syne, sans-serif", fontWeight: 800, fontSize: 20, letterSpacing: "-0.5px", lineHeight: 1 }}>PDF Suite</div>
              <div style={{ fontSize: 11, color: "#666", letterSpacing: "0.05em" }}>ALL-IN-ONE PDF TOOLKIT</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 8, height: 8, borderRadius: "50%", background: serverOk === true ? "#2a9d8f" : serverOk === false ? "#e63946" : "#888" }} />
            <span style={{ fontSize: 12, color: "#666", fontFamily: "DM Mono, monospace" }}>
              {serverOk === true ? "server online" : serverOk === false ? "server offline" : "connecting…"}
            </span>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "40px 40px" }}>
        {!activeTool ? (
          <div style={{ animation: "fadeUp 0.4s ease" }}>
            {/* Hero */}
            <div style={{ textAlign: "center", marginBottom: 48 }}>
              <h1 style={{ fontFamily: "Syne, sans-serif", fontWeight: 800, fontSize: "clamp(32px, 5vw, 56px)", letterSpacing: "-2px", lineHeight: 1.1, marginBottom: 16 }}>
                Every PDF tool<br /><span style={{ color: "#e63946" }}>you'll ever need.</span>
              </h1>
              <p style={{ color: "#777", fontSize: 18, maxWidth: 500, margin: "0 auto 32px" }}>
                Merge, split, rotate, compress, convert — all running locally in your browser.
              </p>
              <input
                placeholder="Search tools…"
                value={search} onChange={e => setSearch(e.target.value)}
                style={{ width: "100%", maxWidth: 400, padding: "14px 20px", borderRadius: 100, border: "1px solid #333", background: "rgba(255,255,255,0.05)", color: "#fff", fontSize: 15, outline: "none" }}
              />
            </div>

            {/* Tool Grid */}
            {Object.entries(CATEGORIES).map(([cat, catInfo]) => {
              const catTools = filtered.filter(t => t.category === cat);
              if (catTools.length === 0) return null;
              return (
                <div key={cat} style={{ marginBottom: 40 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
                    <div style={{ width: 10, height: 10, borderRadius: "50%", background: catInfo.color }} />
                    <span style={{ fontFamily: "Syne, sans-serif", fontWeight: 700, fontSize: 13, letterSpacing: "0.12em", textTransform: "uppercase", color: "#888" }}>{catInfo.label}</span>
                    <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.05)" }} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 16 }}>
                    {catTools.map(t => (
                      <div key={t.id} className="tool-card" onClick={() => setActiveTool(t.id)}
                        style={{ padding: "24px 20px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 14, cursor: "pointer", transition: "all 0.2s", position: "relative", overflow: "hidden" }}>
                        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: t.color, opacity: 0.7 }} />
                        <div style={{ fontSize: 28, marginBottom: 12, fontFamily: "DM Mono, monospace", color: t.color }}>{t.icon}</div>
                        <div style={{ fontFamily: "Syne, sans-serif", fontWeight: 700, fontSize: 15, marginBottom: 6 }}>{t.label}</div>
                        <div style={{ color: "#777", fontSize: 13, lineHeight: 1.5 }}>{t.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ animation: "fadeUp 0.3s ease" }}>
            {/* Tool Header */}
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 36 }}>
              <button onClick={() => setActiveTool(null)} style={{ padding: "8px 16px", background: "rgba(255,255,255,0.06)", border: "1px solid #333", borderRadius: 8, color: "#ccc", cursor: "pointer", fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                ← Back
              </button>
              <div style={{ width: 44, height: 44, borderRadius: 10, background: tool.color + "22", border: `1px solid ${tool.color}44`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, fontFamily: "DM Mono, monospace", color: tool.color }}>
                {tool.icon}
              </div>
              <div>
                <h2 style={{ fontFamily: "Syne, sans-serif", fontWeight: 800, fontSize: 24, letterSpacing: "-0.5px" }}>{tool.label}</h2>
                <p style={{ color: "#777", fontSize: 14 }}>{tool.desc}</p>
              </div>
            </div>

            {/* Tool Content */}
            <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 16, padding: 32 }}>
              {serverOk === false ? (
                <div style={{ textAlign: "center", padding: 40, color: "#e63946" }}>
                  <div style={{ fontSize: 40, marginBottom: 12 }}>⚠</div>
                  <div style={{ fontFamily: "Syne, sans-serif", fontWeight: 700, fontSize: 18 }}>Server offline</div>
                  <div style={{ color: "#888", fontSize: 14, marginTop: 8 }}>The Python PDF server (port 5050) is not running. Please start it to use this tool.</div>
                </div>
              ) : <ToolView />}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ borderTop: "1px solid rgba(255,255,255,0.05)", padding: "24px 40px", marginTop: 40, textAlign: "center" }}>
        <span style={{ color: "#444", fontSize: 13, fontFamily: "DM Mono, monospace" }}>PDF Suite · Powered by pypdf + ReportLab · All processing is local</span>
      </div>
    </div>
  );
}
