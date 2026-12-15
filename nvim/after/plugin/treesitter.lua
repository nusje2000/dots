local treesitter = require('nvim-treesitter')

local ensure_installed = { "c", "lua", "vim", "vimdoc", "query", "typescript", "javascript", "html", "css", "php", "json", "yaml", "bash", "go", "python", "rust", "markdown", "markdown_inline", "helm", "twig", "diff" }
local max_filesize = 800 * 1024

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
