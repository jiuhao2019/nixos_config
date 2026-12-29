local M = {}

-- 生成 C/C++ 头文件保护宏
function M.insert_header_guard()
	local filepath = vim.api.nvim_buf_get_name(0)

	if filepath == "" then
		vim.notify("当前文件尚未保存", vim.log.levels.WARN)
		return
	end

	if vim.bo.filetype ~= "c" and vim.bo.filetype ~= "cpp" then
		vim.notify("当前不是 C/C++ 文件", vim.log.levels.WARN)
		return
	end

	if vim.api.nvim_buf_line_count(0) > 1 or vim.api.nvim_buf_get_lines(0, 0, -1, false)[1] ~= "" then
		vim.notify("文件不为空，取消生成", vim.log.levels.WARN)
		return
	end

	-- 根据文件名生成宏
	local filename = vim.fn.fnamemodify(filepath, ":t:r")
	local guard = filename:gsub("[^%w]", "_"):upper()

	if guard:match("^%d") then
		guard = "_" .. guard
	end

	guard = guard .. "_H"

	local lines = {
		"#ifndef " .. guard,
		"#define " .. guard,
		"",
		"#ifdef __cplusplus",
		'extern "C" {',
		"#endif",
		"",
		"",
		"#ifdef __cplusplus",
		"}",
		"#endif",
		"",
		"#endif /* " .. guard .. " */",
	}

	vim.api.nvim_buf_set_lines(0, 0, -1, false, lines)

	vim.notify("已生成 Header Guard: " .. guard, vim.log.levels.INFO)
end

return M
