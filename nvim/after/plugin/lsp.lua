local cmp = require('cmp')
local luasnip = require('luasnip')

require("luasnip.loaders.from_vscode").lazy_load({
    paths = { vim.fn.stdpath('config') .. '/snippets' }
})

local function jump_placeholder(direction)
    return cmp.mapping(function(fallback)
        if not luasnip.jumpable(direction) then
            fallback()
            return
        end

        luasnip.jump(direction)
    end, { 'i', 's' })
end

cmp.setup({
    sources = {
        { name = 'luasnip' },
        { name = 'nvim_lsp' },
    },
    mapping = {
        ['<C-f>'] = jump_placeholder(1),
        ['<C-b>'] = jump_placeholder(-1),
        ['<Tab>'] = cmp.mapping.select_next_item(),
        ['<S-Tab>'] = cmp.mapping.select_prev_item(),
        ['<CR>'] = cmp.mapping.confirm({ select = false }),
    },
    preselect = 'item',
    completion = {
        completeopt = 'menu,menuone,noinsert'
    },
})

local function allowed_formatters()
    local file = vim.fn.findfile('.nvim-formatters', vim.fn.getcwd() .. ';')
    return file ~= '' and vim.fn.readfile(file) or nil
end

local function format_buffer(bufnr)
    local allowed = allowed_formatters()

    vim.lsp.buf.format({
        bufnr = bufnr,
        filter = function(client)
            return allowed == nil or vim.list_contains(allowed, client.name)
        end,
    })
end

vim.api.nvim_create_autocmd('LspAttach', {
    group = vim.api.nvim_create_augroup('LspKeymaps', { clear = true }),
    callback = function(event)
        local map = function(lhs, rhs, desc)
            vim.keymap.set('n', lhs, rhs, { buffer = event.buf, desc = desc, nowait = true })
        end

        map('gd', vim.lsp.buf.definition, 'Go to definition')
        map('gD', vim.lsp.buf.type_definition, 'Go to type definition')
        map('gi', vim.lsp.buf.implementation, 'Go to implementation')
        map('go', vim.lsp.buf.type_definition, 'Go to type definition')
        map('K', vim.lsp.buf.hover, 'Show hover documentation')
        map('g?', vim.diagnostic.open_float, 'Show diagnostics')
        map('<F2>', vim.lsp.buf.rename, 'Rename symbol')
        map('<F3>', function() format_buffer(event.buf) end, 'Format document')
        map('<F4>', vim.lsp.buf.code_action, 'Execute code action')
    end,
})

vim.keymap.set('n', '<C-Space>', vim.lsp.buf.code_action)

require('mason').setup()

local server_binaries = {
    bashls = 'bash-language-server',
    biome = 'biome',
    cssls = 'vscode-css-language-server',
    eslint = 'vscode-eslint-language-server',
    gopls = 'gopls',
    helm_ls = 'helm_ls',
    html = 'vscode-html-language-server',
    intelephense = 'intelephense',
    jsonls = 'vscode-json-language-server',
    lua_ls = 'lua-language-server',
    phpactor = 'phpactor',
    pylsp = 'pylsp',
    pyright = 'pyright-langserver',
    rust_analyzer = 'rust-analyzer',
    terraformls = 'terraform-ls',
    ts_ls = 'typescript-language-server',
    twiggy_language_server = 'twiggy-language-server',
    yamlls = 'yaml-language-server',
}

local installed_servers = vim.tbl_filter(function(server)
    return vim.fn.executable(server_binaries[server]) == 1
end, vim.tbl_keys(server_binaries))

vim.lsp.enable(installed_servers)
vim.lsp.enable('tsc')

local diagnostic_icons = {
    [vim.diagnostic.severity.ERROR] = '✘',
    [vim.diagnostic.severity.WARN] = '',
    [vim.diagnostic.severity.HINT] = '󰟶',
    [vim.diagnostic.severity.INFO] = '»',
}

vim.diagnostic.config({
    signs = { text = diagnostic_icons },
    virtual_text = {
        prefix = "",
        spacing = 1,
        format = function(diagnostic)
            return diagnostic_icons[diagnostic.severity] .. ' ' .. diagnostic.message
        end
    },
    virtual_lines = false,
})
