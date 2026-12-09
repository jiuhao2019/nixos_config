-- 初始化
require("kitehost").setup({
	default_port = 8000,

	live_reload = {
		enabled = true,
		inject_script = true,
		debounce = 120,
		css_inject = true,
	},

	directory_listing = {
		enabled = true,
		show_hidden = false,
	},
})

-- which-key 分组（可选）
-- local ok, wk = pcall(require, "which-key")
-- if ok then
-- 	wk.add({
-- 		{ "<leader>l", group = "KiteHost" },
-- 	})
-- end

-- 快捷键
-- vim.keymap.set("n", "<leader>ls", "<cmd>KiteHost start<cr>", { desc = "Start (pick path & port)" })

-- vim.keymap.set("n", "<leader>lo", "<cmd>KiteHost open<cr>", { desc = "Open existing port in browser" })

-- vim.keymap.set("n", "<leader>lr", "<cmd>KiteHost reload<cr>", { desc = "Force reload (pick port)" })

-- vim.keymap.set("n", "<leader>lt", "<cmd>KiteHost toggle-live<cr>", { desc = "Toggle live-reload (pick port)" })

-- vim.keymap.set("n", "<leader>li", "<cmd>KiteHost status<cr>", { desc = "Show server status" })

-- vim.keymap.set("n", "<leader>lS", "<cmd>KiteHost stop<cr>", { desc = "Stop one (pick port)" })

-- vim.keymap.set("n", "<leader>lA", "<cmd>KiteHost stop-all<cr>", { desc = "Stop all" })
