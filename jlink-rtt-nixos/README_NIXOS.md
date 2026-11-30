# J-Link RTT Command Console — NixOS

## Persistent commands

Commands, command text, groups and selected group are automatically saved in browser `localStorage`. They survive reloads and browser restarts in the same browser profile. Use **导出 JSON** for backup and **导入 JSON** to restore or transfer a command set. **恢复默认** resets the command list.

## Install as desktop application

```bash
nix build
nix profile add .
```

查看nix profile list
运行list列表列出的对应应用即可

更新文件比如run.sh后，
nix build
nix profile upgrade profile-namexx    



通过 ls ~/.nix-profile/bin/ 查看命令

## RTT setup

Start your existing J-Link GDB Server/debug session first and ensure its RTT Telnet TCP service is listening (normally `127.0.0.1:19021`). Close J-Link RTT Viewer while using this console to avoid competing readers. This tool attaches to the existing RTT TCP service; it does not launch GDB Server or take over the USB probe. Current bridge supports RTT Channel 0.
