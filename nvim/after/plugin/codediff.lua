require('codediff').setup({
    highlights = require('nusje2000.diffcolors'),
    diff = {
        layout = 'side-by-side',
        ignore_trim_whitespace = false,
        highlight_added_deleted_files = true,
        compact = true,
        compact_context_lines = 5,
    },
    explorer = {
        view_mode = 'tree',
    },
    history = {
        view_mode = 'tree',
    },
    keymaps = {
        view = {
            show_help = '<leader>?',
        },
    },
})

vim.keymap.set('n', '<leader>gd', '<cmd>CodeDiff<cr>', { desc = 'Diff uncommitted changes' })
vim.keymap.set('n', '<leader>gD', '<cmd>CodeDiff origin/HEAD...<cr>', { desc = 'Diff branch against origin/HEAD' })
vim.keymap.set('n', '<leader>gh', '<cmd>CodeDiff history<cr>', { desc = 'Browse commit history' })

local breadcrumbs = vim.api.nvim_create_augroup('CodeDiffBreadcrumbs', { clear = true })

local function toggle_breadcrumbs()
    local in_diff = require('codediff').get_session() ~= nil
    require('lspsaga').config.symbol_in_winbar.enable = not in_diff
end

vim.api.nvim_create_autocmd('TabEnter', { group = breadcrumbs, callback = toggle_breadcrumbs })
vim.api.nvim_create_autocmd('User', {
    group = breadcrumbs,
    pattern = { 'CodeDiffOpen', 'CodeDiffClose' },
    callback = toggle_breadcrumbs,
})
