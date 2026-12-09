local M = {}
-- 输入条件	多关键词规则
-- Exclude	匹配任意一个关键词就排除该行（OR）
-- Include	必须包含至少一个关键词（OR）
-- Filename Include	文件路径必须包含至少一个关键词（OR）
-- Filename Exclude	文件路径包含任意一个关键词就排除（OR）
local function contains_any(text, patterns)
	for pattern in patterns:gmatch("%S+") do
		if text:find(pattern, 1, true) then
			return true
		end
	end

	return false
end

local function search_with_rg(globs, title)
	local query = vim.fn.input("Search: ")
	if query == "" then
		return
	end

	local exclude = vim.fn.input("Exclude: ")
	local include = vim.fn.input("Include: ")

	local filename_include = vim.fn.input("Filename Include: ")
	local filename_exclude = vim.fn.input("Filename Exclude: ")

	local glob_args = ""
	for _, glob in ipairs(globs) do
		glob_args = glob_args .. " -g " .. vim.fn.shellescape(glob)
	end

	local command = string.format("rg --json --smart-case%s %s", glob_args, vim.fn.shellescape(query))

	local result = vim.fn.systemlist(command)

	if vim.v.shell_error > 1 then
		print("rg error")
		return
	end

	local items = {}

	for _, line in ipairs(result) do
		local ok, data = pcall(vim.json.decode, line)

		if ok and data.type == "match" then
			local match = data.data
			local text = match.lines.text:gsub("\r?\n$", "")
			local filename = match.path.text

			local excluded = exclude ~= "" and contains_any(text, exclude)

			local included = include == "" or contains_any(text, include)

			local filename_excluded = filename_exclude ~= "" and contains_any(filename, filename_exclude)

			local filename_included = filename_include == "" or contains_any(filename, filename_include)

			if not excluded and included and not filename_excluded and filename_included then
				local submatch = match.submatches[1]

				if submatch then
					table.insert(items, {
						filename = filename,
						lnum = match.line_number,
						col = submatch.start + 1,
						text = text,
					})
				end
			end
		end
	end

	if #items == 0 then
		print("No matches found for [" .. query .. "]")
		return
	end

	vim.fn.setqflist({}, "r", {
		title = title or "Search Results",
		items = items,
	})

	vim.cmd("copen")
	vim.fn.setreg("/", query)
end

function M.search_with_rg_c()
	search_with_rg({ "*.c" }, "Search *.c")
end

function M.search_with_rg_h()
	search_with_rg({ "*.h" }, "Search *.h")
end

function M.search_with_rg_b()
	search_with_rg({ "*.c", "*.h" }, "Search both c, h")
end

function M.search_with_rg_a()
	search_with_rg({ "*.c", "*.h", "*.s", "*.S" }, "Search any")
end

function M.search_with_rg_m()
	search_with_rg({ "*.*" }, "Search any file")
end
return M
