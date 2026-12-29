local M = {}

-- 插入函数注释模板
local function insert_func_header()
	local line = vim.fn.getline(".")
	local func_name = line:match("[%w_]+%s*%(")
	func_name = func_name and func_name:match("[%w_]+") or vim.fn.input("函数名: ")

	if func_name == "" then
		return
	end

	local current_line = vim.fn.line(".")
	local lines = {
		"/***",
		" * @fn    " .. func_name,
		" * @brief ",
		" * @param ",
		" * @return",
		" ***/",
	}

	vim.fn.append(current_line - 1, lines)
end

-- 删除上方函数注释块（包含 @fn）
local function delete_docblock_above()
	local row = vim.api.nvim_win_get_cursor(0)[1]

	for i = row - 1, 1, -1 do
		local line = vim.fn.getline(i)

		if line:match("^%s*/%*%*") then
			-- 查找注释块结束位置
			for j = i, row do
				local l2 = vim.fn.getline(j)

				if l2:match("%*/") then
					-- 检查是否包含 @fn
					local has_fn = false

					for k = i, j do
						if vim.fn.getline(k):match("@fn%s") then
							has_fn = true
							break
						end
					end

					if has_fn then
						vim.cmd(string.format("%d,%dd", i, j))
						return true
					end

					return false
				end
			end

			break
		end
	end

	return false
end

-- Toggle 函数注释
function M.toggle_func_header()
	if delete_docblock_above() then
		vim.notify("已删除函数注释块", vim.log.levels.INFO)
	else
		insert_func_header()
	end
end

return M
