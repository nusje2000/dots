vim.keymap.set('n', '<leader>gg', vim.cmd.Git, { })
vim.keymap.set('n', '<leader>gp', ':G push', { })
vim.keymap.set('n', '<leader>gbn', ':G checkout -B ', { })
vim.keymap.set('n', '<leader>gbc', ':G checkout ', { })
vim.keymap.set('n', '<leader>gP', ':G push --force-with-lease', { })
vim.keymap.set('n', '<leader>gl', ':G log --oneline<cr>', { })

local EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

local function git(root, ...)
    local result = vim.system({ 'git', '-C', root, ... }, { text = true }):wait()
    return result.code == 0 and vim.trim(result.stdout) or nil
end

local function cfile(resolver)
    local ok, path = pcall(vim.fn[resolver])
    return ok and path and (path:gsub('\\(.)', '%1')) or ''
end

local function reveal_directory()
    local path = cfile('fugitive#PorcelainCfile')
    if path == '' or vim.fn.isdirectory(path) == 0 then
        return false
    end

    require('nvim-tree.api').tree.find_file({
        buf = vim.fn.fnamemodify(path, ':p'),
        open = true,
        focus = true,
    })
    return true
end

local function commit_from(resolver)
    return function()
        return vim.fn.FugitiveParse(cfile(resolver))[1]
    end
end

local function blamed_commit()
    local sha = vim.api.nvim_get_current_line():match('^%^?(%x+)')
    return sha and not sha:match('^0+$') and sha or nil
end

local function diff_commit(find_commit)
    return function()
        local root = vim.fn.FugitiveWorkTree()
        local rev = find_commit()
        if root == '' or not rev or not rev:match('^%x+$') or git(root, 'cat-file', '-t', rev) ~= 'commit' then
            return false
        end

        local parent = git(root, 'rev-parse', '--verify', '--quiet', rev .. '^') or EMPTY_TREE
        vim.cmd.CodeDiff({ args = { '-C', root, parent, rev } })
        return true
    end
end

local function override_enter(filetype, handlers)
    vim.api.nvim_create_autocmd('FileType', {
        group = vim.api.nvim_create_augroup('FugitiveEnter_' .. filetype, { clear = true }),
        pattern = filetype,
        callback = function(event)
            local existing = vim.api.nvim_buf_call(event.buf, function()
                return vim.fn.maparg('<CR>', 'n', false, true)
            end)
            if existing.buffer ~= 1 or not existing.rhs then
                return
            end

            local fugitive_default = existing.rhs:gsub('<SID>', '<SNR>' .. existing.sid .. '_')
            vim.keymap.set('n', '<CR>', function()
                local handled = vim.iter(handlers):any(function(handler) return handler() end)
                if handled then
                    return
                end

                local keys = vim.api.nvim_replace_termcodes(fugitive_default, true, false, true)
                vim.api.nvim_feedkeys(keys, 'n', false)
            end, { buffer = event.buf, silent = true, desc = 'Open commit in CodeDiff, else fugitive default' })
        end,
    })
end

override_enter('fugitive', { reveal_directory, diff_commit(commit_from('fugitive#PorcelainCfile')) })
override_enter('git', { diff_commit(commit_from('fugitive#Cfile')) })
override_enter('fugitiveblame', { diff_commit(blamed_commit) })

vim.keymap.set('n', '<leader>gr', function()
    local actions = require('telescope.actions')
    local action_state = require('telescope.actions.state')
    require('telescope.builtin').git_commits({
        attach_mappings = function(prompt_bufnr, _)
            actions.select_default:replace(function()
                local selection = action_state.get_selected_entry()
                actions.close(prompt_bufnr)
                if selection then
                    vim.cmd('G rebase -i ' .. selection.value .. '^')
                end
            end)
            return true
        end,
    })
end)
