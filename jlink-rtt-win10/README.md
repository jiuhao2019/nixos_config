# J-Link RTT 调试助手（串口助手 Tab 布局版）

本版本以用户本次上传的 `serial_debug_tabbed_layout_tabs_swapped_command_list_init_fixed(1).html` 为界面基础，保留其四个页面 Tab、指令列表、数据发送、接收镜像面板和原有布局逻辑；仅将串口连接部分替换为 J-Link RTT WebSocket 桥接连接。

## 运行方式

1. 确认 J-Link 会话已启动，并且 RTT Telnet TCP 服务可用（默认 `127.0.0.1:19021`）。
2. 安装 Python 依赖：

   ```powershell
   py -m pip install -r requirements.txt
   ```

3. 启动桥接服务：

   ```powershell
   py server.py
   ```

4. 浏览器打开 `jlink_rtt_command_console.html`。
5. 进入左侧“串口连接”页面，设置 RTT 主机、TCP 端口和 Channel 0，点击“连接 RTT”。

## 默认端点

- WebSocket 桥接：`ws://127.0.0.1:8765`
- J-Link RTT Telnet：`127.0.0.1:19021`
- 当前桥接实现支持 RTT Channel 0。

## 依赖文件

HTML 仍引用原串口助手项目中的 `checksum.js` 和 `protocol.js`。请将这两个文件放在 HTML 同一目录；本次只收到 HTML 文件，因此没有替用户重建或替换这两个模块。

## 传输说明

RTT 收发通过本机 Python WebSocket 桥接到 J-Link RTT Telnet TCP。发送字节使用 Base64 编码传输，避免 HEX 数据经过 UTF-8 编码时发生字节变化。

## 验证范围

已进行 HTML 结构检查及主 JavaScript 的 `node --check` 语法检查；Python 桥接脚本可通过 `py_compile`。尚未在 Windows 10 浏览器中连接实际 J-Link 硬件验证。
