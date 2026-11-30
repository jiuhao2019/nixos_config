set -U fish_greeting # disable fish greeting
set -g fish_prompt_pwd_dir_length 1
set -p fish_function_path ~/.config/fish/functions

# 来禁用 Ctrl+S 被终端拦截为“暂停输出（XOFF）”的功能。
if status --is-interactive
    stty -ixon
end
#添加nvim为打开文本的editor选项
set -Ux EDITOR nvim
set -Ux VISUAL nvim

set -gx PATH /usr/local/bin $PATH
set -gx PATH /usr/bin $PATH

abbr ls "eza"
abbr ll "eza -T"
abbr ld "eza -lD"

function gg
    git add . && git commit -m (date '+%Y-%m-%d %H:%M:%S')
end
function GG
    git add .
    and git commit --edit -m (date '+%Y-%m-%d %H:%M:%S')
end
abbr gd "git diff"
abbr gl "git pull"
abbr gp "git push"
abbr gs "git status"

abbr rm "rm -irv"

# set PATH so it includes user's private bin if it exists
if test -d "$HOME/bin"
    set PATH "$HOME/bin" $PATH
end

# set PATH so it includes user's private bin if it exists
if test -d "$HOME/.local/bin"
    set PATH "$HOME/.local/bin" $PATH
end

# add J-Link to PATH if it exists
if test -d "$HOME/Downloads/opt/JLink_Linux_V786_x86_64"
    set PATH "$HOME/Downloads/opt/JLink_Linux_V786_x86_64" $PATH
end
# set -Ux PATH $PATH ~/Downloads/opt/JLink_Linux_V786_x86_64/

# starship init fish | source
zoxide init fish | source
alias zz zi
# 代理
set -x http_proxy http://127.0.0.1:7897
set -x https_proxy http://127.0.0.1:7897
set -x NO_PROXY 127.0.0.1,localhost

# 差异比较程序
set -x DIFFPROG vimdiff

#key-bind -> 路径回退
function inverse_cd
    cd ..
    commandline -f repaint
end
bind \co inverse_cd

#覆盖+安静模式
# 解压当前文件夹
function unzip_here
    set -l zip_files *.zip

    if test (count $zip_files) -eq 0
        echo "没有找到zip文件"
        return 1
    end

    for file in $zip_files
        if not test -f $file
            echo "跳过: $file 不是文件"
            continue
        end

        echo "正在解压到当前目录: $file"
        unzip -o $file  # -o 覆盖已有文件
    end
end

set -x MAKEFLAGS "-j"(nproc)

if status is-login
    and isatty stdin
    startx
end

# set -x WEBKIT_DISABLE_DMABUF_RENDERER 1

#lf 退出后即cd到最后的路径
function lf
    set tmp (mktemp)

    command lf -last-dir-path=$tmp $argv

    if test -f $tmp
        set dir (cat $tmp)
        if test -d $dir
            cd $dir
        end
    end

    rm -f $tmp
end

# 带进度条的mv 和cp
# mvg source destination
function mvg
    rsync -a --human-readable --info=progress2 --remove-source-files $argv
    if test $status -eq 0
        for src in $argv[1..-2]
            if test -d "$src"
                find "$src" -depth -type d -empty -delete
            end
        end
    end
end

function cpg
    rsync -a --human-readable --info=progress2 $argv
end

#yazi 退出后即cd到最后的路径
function y
    set tmp (mktemp -t "yazi-cwd.XXXXXX")
    yazi $argv --cwd-file="$tmp"

    if read -z cwd < "$tmp"; and test -n "$cwd"; and test "$cwd" != "$PWD"
        builtin cd -- "$cwd"
    end

    rm -f -- "$tmp"
end

# 总是解压到同名文件夹
function unzip
    set zipfile $argv[1]

    if test -z "$zipfile"
        echo "Usage: unzip <file.zip>"
        return 1
    end

    set dirname (string replace -r '\.zip$' '' -- $zipfile)

    mkdir -p "$dirname"
    command unzip "$zipfile" -d "$dirname"
end
