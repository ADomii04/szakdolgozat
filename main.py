import cv2
import asyncio
import websockets
import json
import base64
import threading
from flask import Flask, request, send_from_directory
from flask_cors import CORS
from ultralytics import YOLO
import time
import os
import uuid
from queue import Queue, Empty

# --- Konfiguráció ---
VIDEO_PATH = "http://192.168.0.112:81/"
WS_HOST = "0.0.0.0"
WS_PORT = 8765
DETECTIONS_DIR = "static/detections"
TARGET_FPS = 25  # Fixált cél FPS

os.makedirs(DETECTIONS_DIR, exist_ok=True)

print("Betöltöm a YOLO modellt...")
model = YOLO("best.pt")

app = Flask(__name__)
CORS(app)

@app.route('/static/detections/<filename>')
def serve_detection(filename):
    return send_from_directory(DETECTIONS_DIR, filename)

def frame_to_base64(frame):
    # Minőség 60-ra vétele (alig észrevehető, de sokkal kisebb adatcsomag = több FPS)
    success, buffer = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 60])
    if not success: return None
    return base64.b64encode(buffer).decode("utf-8")

def detect_weapons(frame, conf_threshold=0.5):
    # imgsz=480: Kisebb felbontáson futtatjuk az AI-t (gyorsabb), de a kép marad eredeti
    results = model(frame, imgsz=480, conf=conf_threshold, verbose=False)
    detections = []
    for r in results:
        for box in r.boxes:
            cls_id = int(box.cls[0])
            detections.append({
                "cls_id": cls_id,
                "cls_name": model.names[cls_id],
                "conf": round(float(box.conf[0]), 2),
                "box": [int(x) for x in box.xyxy[0].cpu().numpy()],
            })
    return detections, results

# --- WebSocket Stream logika ---
def video_producer(frame_queue: Queue):
    cap = cv2.VideoCapture(VIDEO_PATH)
    if not cap.isOpened(): return

    # Precízebb időzítéshez
    frame_duration = 1.0 / TARGET_FPS
    
    while True:
        start_time = time.time()
        ret, frame = cap.read()
        if not ret:
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            print("HIBA: Nem sikerült beolvasni a képet az ESP32-ről!")
            continue
        
        h, w = frame.shape[:2]
        
        # Queue frissítése: dobjuk el a régit, ha nem dolgozták fel
        if frame_queue.full():
            try: frame_queue.get_nowait()
            except Empty: pass
            
        frame_queue.put((frame, w, h))
        
        # Dinamikus várakozás a stabil FPS-hez
        elapsed = time.time() - start_time
        sleep_time = max(0, frame_duration - elapsed)
        time.sleep(sleep_time)

async def stream_handler(websocket):
    frame_queue = stream_handler.frame_queue
    print("Kliens csatlakozott - Streaming indul")
    try:
        while True:
            # Mindig a legfrissebb képet vesszük ki, a régit eldobjuk
            frame_data = None
            while not frame_queue.empty():
                frame_data = frame_queue.get_nowait()
            
            if frame_data:
                frame, w, h = frame_data
                detections, _ = detect_weapons(frame)
                frame_b64 = frame_to_base64(frame)
                
                if frame_b64:
                    for d in detections:
                        d["original_width"], d["original_height"] = w, h
                    
                    payload = {"frame": frame_b64, "detections": detections}
                    await websocket.send(json.dumps(payload))
            
            # Nagyon rövid várakozás, hogy a CPU is lélegezzen
            await asyncio.sleep(0.005) 
                
    except Exception as e:
        print(f"Kapcsolat vége: {e}")

stream_handler.frame_queue = Queue(maxsize=2) # 2 frame puffer

# --- Videó Analízis API (Upload) ---
@app.route("/upload", methods=["POST"])
def upload_video():
    if 'video' not in request.files: return {"error": "Nincs fájl"}, 400
    
    file = request.files['video']
    temp_name = f"temp_{uuid.uuid4().hex}.mp4"
    file.save(temp_name)
    
    cap = cv2.VideoCapture(temp_name)
    analysis_results = []
    frame_count = 0
    
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret: break
        
        if frame_count % 15 == 0:
            detections, results = detect_weapons(frame, conf_threshold=0.4)
            if len(detections) > 0:
                filename = f"detection_{uuid.uuid4().hex}.jpg"
                filepath = os.path.join(DETECTIONS_DIR, filename)
                annotated_frame = results[0].plot()
                cv2.imwrite(filepath, annotated_frame)
                analysis_results.append({
                    "url": f"http://localhost:5000/static/detections/{filename}",
                    "time": f"{round(frame_count / 30, 1)}s",
                    "label": detections[0]["cls_name"]
                })
        frame_count += 1
    
    cap.release()
    if os.path.exists(temp_name): os.remove(temp_name)
    return {"status": "success", "data": analysis_results}

def start_ws():
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    async def ws_main():
        async with websockets.serve(stream_handler, WS_HOST, WS_PORT, ping_interval=None):
            await asyncio.Future()
    loop.run_until_complete(ws_main())

if __name__ == "__main__":
    threading.Thread(target=video_producer, args=(stream_handler.frame_queue,), daemon=True).start()
    threading.Thread(target=start_ws, daemon=True).start()
    app.run(host="0.0.0.0", port=5000, debug=False, threaded=True)