import React, { useState, useEffect, useRef } from "react";

const LiveStream = () => {
  // --- ÁLLAPOTOK ---
  const [activeTab, setActiveTab] = useState("live");
  const [imageSrc, setImageSrc] = useState(null);
  const [detections, setDetections] = useState([]);
  const [connectionStatus, setConnectionStatus] = useState("Connecting...");
  const [analysisResults, setAnalysisResults] = useState([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const wsRef = useRef(null);
  const imgRef = useRef(null);
  const fileInputRef = useRef(null);
  
  // FPS Kontroll (Fix 25 FPS a folyamatosságért)
  const lastFrameTimeRef = useRef(0);
  const MAX_FPS = 25;

  // --- LIVE STREAM WEBSOCKET ---
  useEffect(() => {
    const connectWebSocket = () => {
      if (activeTab !== "live") return;
      
      const ws = new WebSocket("ws://127.0.0.1:8765");
      wsRef.current = ws;

      ws.onopen = () => setConnectionStatus("Connected");
      ws.onclose = () => {
        setConnectionStatus("Disconnected");
        if (activeTab === "live") setTimeout(connectWebSocket, 2000);
      };

      ws.onmessage = (event) => {
        console.log("Adat érkezett!");
        const now = performance.now();
        if (now - lastFrameTimeRef.current >= 1000 / MAX_FPS) {
          const data = JSON.parse(event.data);
          setImageSrc(`data:image/jpeg;base64,${data.frame}`);
          setDetections(data.detections || []);
          lastFrameTimeRef.current = now;
        }
      };
    };

    connectWebSocket();
    return () => wsRef.current?.close();
  }, [activeTab]);

  // --- VIDEÓ ELEMZÉS (UPLOAD) ---
  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setIsAnalyzing(true);
    const formData = new FormData();
    formData.append("video", file);
    try {
      const response = await fetch("http://127.0.0.1:5000/upload", { method: "POST", body: formData });
      const result = await response.json();
      setAnalysisResults(result.data || []);
    } catch (err) { alert("Szerver hiba!"); }
    finally { setIsAnalyzing(false); }
  };

  // --- DINAMIKUS DOBOZOK ---
  const renderBoxes = () => {
    if (!imgRef.current || !imgRef.current.complete || !imageSrc) return null;
    const rect = imgRef.current.getBoundingClientRect();
    
    const origW = detections[0]?.original_width || 640;
    const origH = detections[0]?.original_height || 480;
    const scaleX = rect.width / origW;
    const scaleY = rect.height / origH;

    return detections.map((det, idx) => (
      <div key={idx} style={{
        position: "absolute",
        border: "2px solid #ff3b3b",
        boxShadow: "0 0 12px rgba(255, 59, 59, 0.6)",
        left: `${imgRef.current.offsetLeft + det.box[0] * scaleX}px`,
        top: `${imgRef.current.offsetTop + det.box[1] * scaleY}px`,
        width: `${(det.box[2] - det.box[0]) * scaleX}px`,
        height: `${(det.box[3] - det.box[1]) * scaleY}px`,
        pointerEvents: "none",
        zIndex: 10
      }}>
        <span style={styles.boxLabel}>{det.cls_name.toUpperCase()}</span>
      </div>
    ));
  };

  return (
    <div style={styles.appWrapper}>
      {/* Navigáció */}
      <nav style={styles.navbar}>
        <button onClick={() => setActiveTab("live")} style={{...styles.navBtn, color: activeTab === "live" ? "#ff3b3b" : "#666", borderBottom: activeTab === "live" ? "2px solid #ff3b3b" : "none"}}>LIVE FEED</button>
        <button onClick={() => setActiveTab("analysis")} style={{...styles.navBtn, color: activeTab === "analysis" ? "#ff3b3b" : "#666", borderBottom: activeTab === "analysis" ? "2px solid #ff3b3b" : "none"}}>FORENSIC SCAN</button>
      </nav>

      {/* Main Content (Grid-alapú tökéletes középre igazítás) */}
      <main style={styles.mainArea}>
        {activeTab === "live" ? (
          <div style={styles.centeredWrapper}>
            <div style={styles.statusInfo}>
              <span style={{...styles.dot, backgroundColor: connectionStatus === "Connected" ? "#0f8" : "#f44"}} />
              {connectionStatus.toUpperCase()} | {MAX_FPS} FPS
            </div>
            <h1 style={styles.header}>WEAPON <span style={{color: "#ff3b3b"}}>DETECTOR</span></h1>
            
            <div style={styles.videoFrame}>
              {imageSrc ? (
                <div style={{position: "relative", width: "100%", height: "100%", display: "flex", justifyContent: "center"}}>
                  <img ref={imgRef} src={imageSrc} alt="Stream" style={styles.liveImg} />
                  {renderBoxes()}
                </div>
              ) : (
                <div style={styles.loader}>AWAITING ENCRYPTED FEED...</div>
              )}
            </div>
          </div>
        ) : (
          <div style={styles.centeredWrapper}>
            <h1 style={styles.header}>FORENSIC <span style={{color: "#ff3b3b"}}>ANALYSIS</span></h1>
            <label style={styles.uploadBtn}>
              {isAnalyzing ? "AI SCANNING..." : "SELECT SOURCE VIDEO"}
              <input ref={fileInputRef} type="file" onChange={handleFileUpload} style={{display: "none"}} />
            </label>

            <div style={styles.gallery}>
              {analysisResults.map((res, i) => (
                <div key={i} style={styles.card}>
                  <img src={res.url} alt="Detection" style={{width: "100%"}} />
                  <div style={styles.cardInfo}>{res.label.toUpperCase()} @ {res.time}</div>
                </div>
              ))}
            </div>

            {analysisResults.length > 0 && !isAnalyzing && (
              <div style={styles.btnRow}>
                <button onClick={() => setAnalysisResults([])} style={styles.discardBtn}>DISCARD ALL</button>
                <button onClick={() => {alert("Saved to Archive!"); setAnalysisResults([])}} style={styles.saveBtn}>SAVE TO ARCHIVE</button>
              </div>
            )}
          </div>
        )}
      </main>

      <style>{`
        html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; background: #0a0a0a; font-family: sans-serif; overflow: hidden; }
      `}</style>
    </div>
  );
};

// --- STÍLUSOK ---
const styles = {
  appWrapper: { width: "100vw", height: "100vh", display: "flex", flexDirection: "column" },
  navbar: { height: "60px", background: "#111", borderBottom: "1px solid #222", display: "flex", justifyContent: "center", gap: "50px", alignItems: "center", zIndex: 100 },
  navBtn: { background: "none", border: "none", cursor: "pointer", fontWeight: "900", letterSpacing: "2px", fontSize: "12px", transition: "0.2s", height: "100%", padding: "0 10px" },
  mainArea: { flex: 1, display: "grid", placeItems: "center", overflowY: "auto", width: "100%", height: "100%" },
  centeredWrapper: { display: "flex", flexDirection: "column", alignItems: "center", width: "100%", padding: "40px 0" },
  header: { color: "white", letterSpacing: "12px", fontWeight: "100", margin: "10px 0 30px 0", fontSize: "2.2rem", textAlign: "center" },
  statusInfo: { fontSize: "10px", color: "#555", letterSpacing: "2px", display: "flex", alignItems: "center", marginBottom: "10px" },
  dot: { width: "7px", height: "7px", borderRadius: "50%", marginRight: "10px", boxShadow: "0 0 5px currentColor" },
  
  // OPTIMALIZÁLT MÉRET (850px)
  videoFrame: { 
    position: "relative", 
    width: "90%", 
    maxWidth: "1150px", // Megemeltük a méretet az ideálisra
    minWidth: "500px",
    aspectRatio: "16/9", 
    background: "#000", 
    borderRadius: "12px", 
    overflow: "hidden", 
    boxShadow: "0 40px 80px rgba(0,0,0,0.9)", 
    border: "1px solid #1a1a1a" 
  },
  liveImg: { width: "100%", height: "100%", objectFit: "contain", display: "block" },
  loader: { height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#222", letterSpacing: "4px", fontSize: "1.2rem" },
  boxLabel: { position: "absolute", top: "-24px", left: "-2px", background: "#ff3b3b", color: "white", fontSize: "11px", padding: "2px 8px", fontWeight: "bold" },
  
  // GALÉRIA & GOMBOK
  uploadBtn: { background: "#ff3b3b", color: "white", padding: "18px 45px", borderRadius: "4px", cursor: "pointer", fontWeight: "bold", letterSpacing: "1px", transition: "0.2s" },
  gallery: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "25px", width: "90%", maxWidth: "1100px", marginTop: "50px" },
  card: { background: "#151515", border: "1px solid #222", borderRadius: "8px", overflow: "hidden", boxShadow: "0 10px 20px rgba(0,0,0,0.3)" },
  cardInfo: { padding: "12px", fontSize: "11px", color: "#666", textAlign: "center", fontWeight: "bold" },
  btnRow: { display: "flex", gap: "25px", marginTop: "50px", paddingBottom: "80px" },
  discardBtn: { background: "none", border: "2px solid #ff3b3b", color: "#ff3b3b", padding: "12px 30px", cursor: "pointer", fontWeight: "bold", borderRadius: "4px" },
  saveBtn: { background: "#0f8", border: "none", color: "#000", padding: "14px 35px", fontWeight: "bold", cursor: "pointer", borderRadius: "4px" }
};

export default LiveStream;