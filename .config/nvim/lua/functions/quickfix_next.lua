----------------------------------------------------------------------
--      👇 打开 Quickfix 窗口时：
--          绑定 <C-n> 为 :cnext
--          绑定 <C-p> 为 :cprev
--          全局有效（比如跳到别的 buffer 后还能继续按）
--      👆 关闭 Quickfix 窗口时：
--          取消这两个映射（全局解绑）
-- local M = {}
-- 
-- local quickfix_keys_bound = false
-- 
-- local function bind_quickfix_keys()
-- 	print("BIND QF KEYS")
-- 	print(debug.traceback())
-- 	if not quickfix_keys_bound then
-- 		vim.keymap.set("n", "<C-n>", "<cmd>cnext<CR>", { noremap = true, silent = true })
-- 		vim.keymap.set("n", "<C-p>", "<cmd>cprev<CR>", { noremap = true, silent = true })
-- 		quickfix_keys_bound = true
-- 	end
-- end
-- 
-- local function unbind_quickfix_keys()
-- 	print("UNBIND QF KEYS")
-- 	print(debug.traceback())
-- 	if quickfix_keys_bound then
-- 		vim.keymap.del("n", "<C-n>")
-- 		vim.keymap.del("n", "<C-p>")
-- 		quickfix_keys_bound = false
-- 	end
-- end
-- 
-- function M.setup()
-- 	vim.api.nvim_create_autocmd("BufWinEnter", {
-- 		pattern = "*",
-- 		callback = function()
-- 			if vim.bo.buftype == "quickfix" then
-- 				bind_quickfix_keys()
-- 			end
-- 		end,
-- 	})
-- 
-- 	vim.api.nvim_create_autocmd("BufWinLeave", {
-- 		pattern = "*",
-- 		callback = function()
-- 			if vim.bo.buftype == "quickfix" then
-- 				unbind_quickfix_keys()
-- 			end
-- 		end,
-- 	})
-- 
-- 	vim.api.nvim_create_autocmd("FileType", {
-- 		pattern = "qf",
-- 		callback = function()
-- 			vim.keymap.set("n", "<CR>", function()
-- 				-- 强制选中光标那行
-- 				vim.cmd("execute 'cc ' . line('.')") -- line('.') 是 quickfix 行号
-- 				vim.cmd("cclose")
-- 				vim.cmd("nohlsearch")
-- 			end, { buffer = true, silent = true })
-- 		end,
-- 	})
-- end
-- 
-- return M



local M = {}

local quickfix_keys_bound = false

local function bind_quickfix_keys()
    if quickfix_keys_bound then
        return
    end

    vim.keymap.set("n", "<C-n>", "<cmd>cnext<CR>", {
        noremap = true,
        silent = true,
    })

    vim.keymap.set("n", "<C-p>", "<cmd>cprev<CR>", {
        noremap = true,
        silent = true,
    })

    quickfix_keys_bound = true
end

local function unbind_quickfix_keys()
    if not quickfix_keys_bound then
        return
    end

    vim.keymap.del("n", "<C-n>")
    vim.keymap.del("n", "<C-p>")

    quickfix_keys_bound = false
end

local function has_quickfix_window()
    for _, win in ipairs(vim.api.nvim_list_wins()) do
        local buf = vim.api.nvim_win_get_buf(win)

        if vim.bo[buf].buftype == "quickfix" then
            return true
        end
    end

    return false
end

function M.setup()
    local group = vim.api.nvim_create_augroup("QuickfixKeys", {
        clear = true,
    })

    vim.api.nvim_create_autocmd("BufWinEnter", {
        group = group,
        callback = function(ev)
            if vim.bo[ev.buf].buftype == "quickfix" then
                bind_quickfix_keys()
            end
        end,
    })

    vim.api.nvim_create_autocmd("BufWinLeave", {
        group = group,
        callback = function(ev)
            if vim.bo[ev.buf].buftype == "quickfix" then
                vim.schedule(function()
                    if not has_quickfix_window() then
                        unbind_quickfix_keys()
                    end
                end)
            end
        end,
    })

    vim.api.nvim_create_autocmd("FileType", {
        group = group,
        pattern = "qf",
        callback = function(ev)
            vim.keymap.set("n", "<CR>", function()
                vim.cmd("cc " .. vim.fn.line("."))
                vim.cmd("cclose")
                vim.cmd("nohlsearch")
            end, {
                buffer = ev.buf,
                silent = true,
            })
        end,
    })
end

return M
