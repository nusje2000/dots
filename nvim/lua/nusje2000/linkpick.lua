local M = {}

local LABELS = "abcdefghijklmnoprtuwxyz"

vim.api.nvim_set_hl(0, "LinkpickLabel", { default = true, fg = "#ffffff", bg = "#2668d6", bold = true })
vim.api.nvim_set_hl(0, "LinkpickHint", { default = true, fg = "#e6e6e6", bg = "#303030" })

local function target_windows()
    return vim.tbl_filter(function(win)
        return vim.api.nvim_win_get_config(win).relative == ""
    end, vim.api.nvim_tabpage_list_wins(0))
end

local function show(text, config, hl)
    local buf = vim.api.nvim_create_buf(false, true)
    vim.api.nvim_buf_set_lines(buf, 0, -1, false, { text })
    local win = vim.api.nvim_open_win(buf, false, vim.tbl_extend("force", {
        width = vim.fn.strdisplaywidth(text),
        height = 1,
        style = "minimal",
        focusable = false,
        zindex = 250,
        noautocmd = true,
    }, config))
    vim.wo[win].winhighlight = "Normal:" .. hl .. ",FloatBorder:" .. hl
    return win
end

local function label_float(win, label)
    local text = " " .. label:upper() .. " "
    return show(text, {
        relative = "win",
        win = win,
        row = math.max(0, math.floor(vim.api.nvim_win_get_height(win) / 2) - 1),
        col = math.max(0, math.floor((vim.api.nvim_win_get_width(win) - #text) / 2) - 1),
        border = "rounded",
    }, "LinkpickLabel")
end

local function hint_float(label)
    local text = " " .. label .. "   a-z window   v vsplit   esc cancel "
    return show(text, {
        relative = "editor",
        row = vim.o.lines - 3,
        col = math.max(0, math.floor((vim.o.columns - vim.fn.strdisplaywidth(text)) / 2)),
    }, "LinkpickHint")
end

local function edit(path)
    local ok, err = pcall(vim.cmd, "edit " .. vim.fn.fnameescape(path))
    if not ok then
        vim.notify(err, vim.log.levels.ERROR)
    end
    return ok
end

local function open_file(path, line, col)
    return function(win)
        vim.api.nvim_set_current_win(win)
        if edit(path) and line > 0 then
            pcall(vim.api.nvim_win_set_cursor, win, { line, math.max(col - 1, 0) })
            vim.cmd("normal! zz")
        end
    end
end

function M.show_commit(sha, git_dir)
    if vim.fn.exists("*FugitiveFind") == 0 then
        vim.notify("linkpick: vim-fugitive is needed to show commits", vim.log.levels.ERROR)
        return
    end
    edit(vim.fn.FugitiveFind(sha, git_dir))
end

local function open_commit(sha, git_dir)
    return function(win)
        vim.api.nvim_set_current_win(win)
        M.show_commit(sha, git_dir)
    end
end

local function pick(label, open)
    vim.cmd("stopinsert")
    local wins = target_windows()
    local by_label = {}
    local floats = { hint_float(label) }
    for i, win in ipairs(wins) do
        local label = LABELS:sub(i, i)
        if label ~= "" then
            by_label[label] = win
            table.insert(floats, label_float(win, label))
        end
    end
    vim.cmd("redraw")
    local ok, key = pcall(vim.fn.getcharstr)
    for _, win in ipairs(floats) do
        pcall(vim.api.nvim_win_close, win, true)
    end
    if not ok then
        return
    end
    if key == "v" then
        vim.cmd("botright vsplit")
        open(vim.api.nvim_get_current_win())
        return
    end
    local win = by_label[key:lower()]
    if win then
        open(win)
    end
end

function M.open(path, line, col)
    vim.schedule(function()
        pick(vim.fn.fnamemodify(path, ":~:."), open_file(path, line, col))
    end)
    return ""
end

function M.open_commit(sha, git_dir)
    vim.schedule(function()
        pick("commit " .. sha:sub(1, 12), open_commit(sha, git_dir))
    end)
    return ""
end

return M
