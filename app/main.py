from datetime import datetime
from typing import Dict, List, Set, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles


class ConnectionManager:
    def __init__(self) -> None:
        self.active_connections: Set[WebSocket] = set()
        self.usernames_by_ws: Dict[WebSocket, str] = {}

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> Optional[str]:
        self.active_connections.discard(websocket)
        return self.usernames_by_ws.pop(websocket, None)

    def set_username(self, websocket: WebSocket, username: str) -> None:
        self.usernames_by_ws[websocket] = username

    def list_usernames(self) -> List[str]:
        return [u for u in self.usernames_by_ws.values() if u]

    async def broadcast(self, message: Dict) -> None:
        stale_connections: List[WebSocket] = []
        for connection in list(self.active_connections):
            try:
                await connection.send_json(message)
            except Exception:
                stale_connections.append(connection)
        for stale in stale_connections:
            self.disconnect(stale)


app = FastAPI(title="FastAPI WebSocket Chat")

app.mount("/static", StaticFiles(directory="static"), name="static")

manager = ConnectionManager()


@app.get("/")
async def index() -> HTMLResponse:
    with open("static/index.html", "r", encoding="utf-8") as f:
        return HTMLResponse(f.read())


@app.websocket("/ws/chat")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_json()
            event_type = data.get("type")

            if event_type == "join":
                username = (data.get("username") or "Misafir").strip() or "Misafir"
                manager.set_username(websocket, username)
                await manager.broadcast({
                    "type": "system",
                    "message": f"{username} sohbete katıldı",
                    "timestamp": datetime.utcnow().isoformat(),
                })
                await manager.broadcast({"type": "users", "users": manager.list_usernames()})

            elif event_type == "message":
                text = (data.get("message") or "").strip()
                if not text:
                    continue
                username = manager.usernames_by_ws.get(websocket, "Misafir")
                await manager.broadcast({
                    "type": "message",
                    "username": username,
                    "message": text,
                    "timestamp": datetime.utcnow().isoformat(),
                })

            elif event_type == "typing":
                username = manager.usernames_by_ws.get(websocket, "Misafir")
                await manager.broadcast({
                    "type": "typing",
                    "username": username,
                    "isTyping": True,
                })

            elif event_type == "stop_typing":
                username = manager.usernames_by_ws.get(websocket, "Misafir")
                await manager.broadcast({
                    "type": "typing",
                    "username": username,
                    "isTyping": False,
                })

    except WebSocketDisconnect:
        username = manager.disconnect(websocket)
        await manager.broadcast({
            "type": "system",
            "message": f"{(username or 'Bir kullanıcı')} ayrıldı",
            "timestamp": datetime.utcnow().isoformat(),
        })
        await manager.broadcast({"type": "users", "users": manager.list_usernames()})


