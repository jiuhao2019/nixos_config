local M = {}
local function search_cursor_word_with_rg(file_globs, title)
	local word = vim.fn.expand("<cword>")
	if word == "" then
		print("No word under cursor")
		return
	end

	local glob_args = ""
	for _, glob in ipairs(file_globs) do
		glob_args = glob_args .. " -g " .. vim.fn.shellescape(glob)
	end

	local command = string.format("rg --json --smart-case%s %s", glob_args, vim.fn.shellescape(word))

	local result = vim.fn.systemlist(command)

	if vim.v.shell_error ~= 0 and #result == 0 then
		print("rg returned non-zero exit code")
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
		print("No matches found for [" .. word .. "]")
		return
	end

	vim.fn.setqflist({}, "r", {
		title = title or "Search Results",
		items = items,
	})

	vim.cmd("copen")
	vim.fn.setreg("/", word)
end


function M.search_cursorword_c()
	search_cursor_word_with_rg({ "*.c" }, "Search .c files")
end

function M.search_cursorword_h()
	search_cursor_word_with_rg({ "*.h" }, "Search .h files")
end

function M.search_cursorword_b()
	search_cursor_word_with_rg({ "*.c", "*.h" }, "Search both source files")
end

function M.search_cursorword_a()
	search_cursor_word_with_rg({ "*.c", "*.h", "*.s", "*.S" }, "Search all source files")
end

function M.search_cursorword_m()
	search_cursor_word_with_rg({ "*.*" }, "Search any files")
end
return M
