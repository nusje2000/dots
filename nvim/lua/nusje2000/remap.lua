vim.keymap.set('t', '<Esc>', "<C-\\><C-n>")

vim.keymap.set('n', '<leader>q', vim.cmd.quit)
vim.keymap.set('n', '<leader>t', vim.cmd.tabnew)
vim.keymap.set('n', '<leader>T', vim.cmd.tabclose)

local tmux_direction = {
    h = { flag = 'L', edge = 'pane_at_left' },
    j = { flag = 'D', edge = 'pane_at_bottom' },
    k = { flag = 'U', edge = 'pane_at_top' },
    l = { flag = 'R', edge = 'pane_at_right' },
}

local navigate = function(direction)
    local before = vim.api.nvim_get_current_win()
    vim.cmd.wincmd(direction)
    if not vim.env.TMUX or before ~= vim.api.nvim_get_current_win() then
        return
    end
    local target = tmux_direction[direction]
    vim.fn.system({
        'tmux', 'if', '-F', '-t', vim.env.TMUX_PANE, '#{' .. target.edge .. '}', '',
        'select-pane -t ' .. vim.env.TMUX_PANE .. ' -' .. target.flag,
    })
end

for direction in pairs(tmux_direction) do
    vim.keymap.set('n', '<C-' .. direction .. '>', function() navigate(direction) end)
end

vim.keymap.set('n', '<leader>n', function () vim.cmd('Telescope notify') end)
vim.keymap.set('n', '<leader>w', function () vim.cmd('w') end)

vim.api.nvim_create_autocmd('FileType', {
    pattern = { 'php' },
    callback = function()
        vim.schedule(function()
            vim.keymap.set('n', '<F5>', function() require('dap').continue() end)
            vim.keymap.set('n', '<F10>', function() require('dap').step_over() end)
            vim.keymap.set('n', '<F11>', function() require('dap').step_into() end)
            vim.keymap.set('n', '<F12>', function() require('dap').step_out() end)
            vim.keymap.set('n', '<Leader>b', function() require('dap').toggle_breakpoint() end)
            vim.keymap.set('n', '<Leader>B', function() require('dap').set_breakpoint() end)
            vim.keymap.set('n', '<Leader>lp',
                function() require('dap').set_breakpoint(nil, nil, vim.fn.input('Log point message: ')) end)
            vim.keymap.set('n', '<Leader>dr', function() require('dap').repl.open() end)
            vim.keymap.set('n', '<Leader>dl', function() require('dap').run_last() end)

            vim.keymap.set({ 'n', 'v' }, '<Leader>dh', function()
                require('dap.ui.widgets').hover()
            end)

            vim.keymap.set({ 'n', 'v' }, '<Leader>dp', function()
                require('dap.ui.widgets').preview()
            end)

            vim.keymap.set('n', '<Leader>df', function()
                local widgets = require('dap.ui.widgets')
                widgets.centered_float(widgets.frames)
            end)

            vim.keymap.set('n', '<Leader>ds', function()
                local widgets = require('dap.ui.widgets')
                widgets.centered_float(widgets.scopes)
            end)
        end)
    end
})
