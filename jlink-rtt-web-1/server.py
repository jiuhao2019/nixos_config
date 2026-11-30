#!/usr/bin/env python3
"""Local WebSocket <-> SEGGER J-Link RTT Telnet bridge.

Attach mode: connect to an already-running J-Link session's RTT Telnet port.
Default endpoint is 127.0.0.1:19021. This process does not open a second
debug connection to the probe.
"""
import asyncio
import json
import base64
import websockets

async def handler(websocket):
    tcp_reader = None
    tcp_writer = None
    reader_task = None
    send_lock = asyncio.Lock()

    async def send_json(payload):
        try:
            await websocket.send(json.dumps(payload, ensure_ascii=False))
        except websockets.ConnectionClosed:
            pass

    async def read_rtt():
        try:
            while True:
                data = await tcp_reader.read(4096)
                if not data:
                    await send_json({"type": "status", "state": "disconnected",
                                     "message": "J-Link RTT TCP 已关闭"})
                    break
                await send_json({"type": "rx", "data": base64.b64encode(data).decode("ascii")})
        except (asyncio.CancelledError, OSError):
            pass

    try:
        async for raw in websocket:
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                await send_json({"type": "error", "message": "无效的 JSON 消息"})
                continue

            if msg.get("type") == "connect":
                if reader_task:
                    reader_task.cancel()
                    await asyncio.gather(reader_task, return_exceptions=True)
                    reader_task = None
                if tcp_writer:
                    tcp_writer.close()
                    try:
                        await tcp_writer.wait_closed()
                    except OSError:
                        pass
                    tcp_writer = None

                host = str(msg.get("host", "127.0.0.1"))
                port = int(msg.get("port", 19021))
                channel = int(msg.get("channel", 0))
                if not (1 <= port <= 65535) or channel != 0:
                    await send_json({"type": "error", "message": "当前桥接版本仅支持有效 TCP 端口和 RTT Channel 0"})
                    continue
                try:
                    tcp_reader, tcp_writer = await asyncio.wait_for(
                        asyncio.open_connection(host, port), timeout=5
                    )
                    await send_json({"type": "status", "state": "connected",
                                     "message": f"已连接 {host}:{port} / RTT Channel 0"})
                    reader_task = asyncio.create_task(read_rtt())
                except (OSError, asyncio.TimeoutError) as exc:
                    await send_json({"type": "status", "state": "error",
                                     "message": f"连接 {host}:{port} 失败：{exc}"})

            elif msg.get("type") == "tx":
                if not tcp_writer or tcp_writer.is_closing():
                    await send_json({"type": "error", "message": "RTT TCP 尚未连接"})
                    continue
                if msg.get("encoding") == "base64":
                    try:
                        data = base64.b64decode(str(msg.get("data", "")), validate=True)
                    except (ValueError, TypeError) as exc:
                        await send_json({"type": "error", "message": f"无效的 Base64 发送数据：{exc}"})
                        continue
                else:
                    data = str(msg.get("data", "")).encode("utf-8")
                try:
                    async with send_lock:
                        tcp_writer.write(data)
                        await tcp_writer.drain()
                except OSError as exc:
                    await send_json({"type": "error", "message": f"RTT 发送失败：{exc}"})

    finally:
        if reader_task:
            reader_task.cancel()
        if tcp_writer:
            tcp_writer.close()
            try:
                await tcp_writer.wait_closed()
            except OSError:
                pass

async def main():
    print("J-Link RTT WebSocket bridge listening at ws://127.0.0.1:8765")
    print("Connect HTML to J-Link RTT Telnet TCP port (default 127.0.0.1:19021).")
    async with websockets.serve(handler, "127.0.0.1", 8765, max_size=2**20):
        await asyncio.Future()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\\nBridge stopped.")
