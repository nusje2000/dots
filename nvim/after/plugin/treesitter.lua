local treesitter = require('nvim-treesitter')

local ensure_installed = {
    'typescript', 'tsx', 'javascript', 'jsdoc', 'html', 'css', 'scss', 'graphql', 'prisma',
    'php', 'php_only', 'phpdoc', 'twig', 'blade', 'liquid',
    'python', 'go', 'rust', 'c', 'bash', 'sql', 'regex',
    'lua', 'luadoc', 'vim', 'vimdoc', 'query',
    'json', 'yaml', 'toml', 'xml', 'ini', 'csv', 'editorconfig',
    'dockerfile', 'nginx', 'helm', 'gotmpl', 'terraform', 'hcl',
    'markdown', 'markdown_inline',
    'diff', 'gitcommit', 'git_rebase', 'git_config', 'gitignore', 'gitattributes',
}
local max_filesize = 800 * 1024

vim.filetype.add({ extension = { mdx = 'mdx' } })
vim.treesitter.language.register('markdown', 'mdx')
vim.treesitter.language.register('bash', 'env')

local missing = vim.tbl_filter(function(lang)
    return not vim.list_contains(treesitter.get_installed(), lang)
end, ensure_installed)
if #missing > 0 then
    treesitter.install(missing)
end

local function too_large(buf)
    local ok, stats = pcall(vim.uv.fs_stat, vim.api.nvim_buf_get_name(buf))
    return ok and stats ~= nil and stats.size > max_filesize
end

local function attach(buf, lang)
    if too_large(buf) or not pcall(vim.treesitter.start, buf, lang) then
        return
    end

    if vim.treesitter.query.get(lang, 'indents') then
        vim.bo[buf].indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
    end
end

vim.api.nvim_create_autocmd('FileType', {
    group = vim.api.nvim_create_augroup('TreesitterAttach', { clear = true }),
    callback = function(event)
        local lang = vim.treesitter.language.get_lang(event.match)
        if not lang or not vim.api.nvim_buf_is_valid(event.buf) then
            return
        end

        if vim.list_contains(treesitter.get_installed(), lang) then
            attach(event.buf, lang)
            return
        end

        if vim.list_contains(treesitter.get_available(), lang) then
            treesitter.install(lang):await(function()
                vim.schedule(function()
                    if vim.api.nvim_buf_is_valid(event.buf) then
                        attach(event.buf, lang)
                    end
                end)
            end)
        end
    end,
})
