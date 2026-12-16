local lint = require('lint')

-- phpcs runs here, not via phpactor: phpactor truncates stdin at 64 KiB, so large files get bogus diagnostics.
lint.linters_by_ft = {
    php = { 'phpcs' },
}

vim.api.nvim_create_autocmd({ 'BufReadPost', 'BufWritePost', 'InsertLeave' }, {
    group = vim.api.nvim_create_augroup('nvim-lint', { clear = true }),
    callback = function()
        lint.try_lint()
    end,
})
