# J-Link RTT Command Console

## Architecture

Browser HTML -> local Python WebSocket bridge (`127.0.0.1:8765`) -> J-Link RTT Telnet TCP (`127.0.0.1:19021`) -> target RTT Channel 0.

This is **attach mode**: the bridge connects to an already-running J-Link session. It does not open a second SWD/J-Link connection.

## Start

1. Install the SEGGER J-Link Software and Documentation Pack.
2. Start your existing J-Link GDB Server/debug session and make sure RTT is available.
3. Close J-Link RTT Viewer / RTT Client while using this page. SEGGER warns that multiple host readers can consume/steal the same RTT data.
4. Install Python dependency:

   ```bash
   python -m pip install -r requirements.txt
   ```

5. Start bridge:

   ```bash
   python server.py
   ```

6. Open `jlink_rtt_command_console.html` in Chromium/Firefox.
7. Click **连接设置** if needed; default TCP endpoint is `127.0.0.1:19021`. Click **连接 RTT**.

## Notes

- Default RTT Telnet port is 19021. If your J-Link session uses another port, change it in the connection settings.
- This first bridge version supports RTT Channel 0 only.
- Select CR+LF / CR / LF according to the command parser in your STM32 firmware.
- RTT down-channel input is a byte stream, not a packet protocol. Your firmware must read Channel 0 input (for example `SEGGER_RTT_Read(0, ...)` or `SEGGER_RTT_GetKey()`).
- If the connection is refused, confirm the J-Link session is active and its RTT Telnet server is listening.
- If RTT auto-detection fails, configure the RTT control-block address/search range in the J-Link session. See SEGGER RTT documentation.

## Important

Do not run J-Link RTT Viewer and this custom tool as simultaneous readers of the same RTT session. Both may consume data from the same up-channel ring buffer.
