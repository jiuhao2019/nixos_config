local M = {}
local function search_with_rg(globs, title)
	local query = vim.fn.input("Search: ")
	if query == "" then
		return
	end

	local glob_args = ""
	for _, g in ipairs(globs) do
		glob_args = glob_args .. " -g " .. vim.fn.shellescape(g)
	end

	local command = string.format("rg --json --smart-case%s %s 2>/dev/null", glob_args, vim.fn.shellescape(query))

	local result = vim.fn.systemlist(command)

	if vim.v.shell_error ~= 0 and #result == 0 then
		print("rg error")
		return
	end

	local items = {}

	for _, line in ipairs(result) do
		local ok, data = pcall(vim.json.decode, line)

		if ok and data.type == "match" then
			local match = data.data
			local submatch = match.submatches[1]

			if submatch then
				table.insert(items, {
					filename = match.path.text,
					lnum = match.line_number,
					col = submatch.start + 1,
					text = match.lines.text:gsub("\r?\n$", ""),
				})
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
