local function gh(repo)
    return 'https://github.com/' .. repo
end

local function run_build_steps(event)
    local name, kind, path = event.data.spec.name, event.data.kind, event.data.path
    if kind == 'delete' then
        return
    end

    if name == 'LuaSnip' then
        vim.system({ 'make', 'install_jsregexp' }, { cwd = path }):wait()
    end

    if name == 'nvim-treesitter' and kind == 'update' then
        if not event.data.active then
            vim.cmd.packadd('nvim-treesitter')
        end
        vim.cmd('TSUpdate')
    end
end

vim.api.nvim_create_autocmd('PackChanged', {
    group = vim.api.nvim_create_augroup('PluginBuildSteps', { clear = true }),
    callback = run_build_steps,
})

vim.pack.add({
    gh('nvim-lua/plenary.nvim'),
    { src = gh('nvim-telescope/telescope.nvim'), version = vim.version.range('0.2') },
    gh('nvim-telescope/telescope-ui-select.nvim'),
    { src = gh('bluz71/vim-moonfly-colors'), name = 'moonfly' },

    { src = gh('nvim-treesitter/nvim-treesitter'), version = 'main' },
    gh('tpope/vim-fugitive'),
    gh('esmuellert/codediff.nvim'),
    gh('barrettruth/diffs.nvim'),
    gh('mbbill/undotree'),
    gh('github/copilot.vim'),
    gh('nvim-lualine/lualine.nvim'),
    gh('lewis6991/gitsigns.nvim'),
    gh('prettier/vim-prettier'),
    gh('nvim-tree/nvim-tree.lua'),
    gh('nvim-tree/nvim-web-devicons'),
    gh('ThePrimeagen/harpoon'),
    gh('chaoren/vim-imageview'),
    gh('hiphish/rainbow-delimiters.nvim'),
    gh('MeanderingProgrammer/render-markdown.nvim'),

    gh('mason-org/mason.nvim'),
    { src = gh('neovim/nvim-lspconfig'), version = vim.version.range('2') },
    gh('nvimdev/lspsaga.nvim'),
    gh('qvalentin/helm-ls.nvim'),

    gh('hrsh7th/nvim-cmp'),
    gh('hrsh7th/cmp-nvim-lsp'),
    { src = gh('L3MON4D3/LuaSnip'), version = vim.version.range('2') },
    gh('saadparwaiz1/cmp_luasnip'),

    gh('folke/noice.nvim'),
    gh('MunifTanjim/nui.nvim'),
    gh('rcarriga/nvim-notify'),

    gh('mfussenegger/nvim-lint'),

    gh('mfussenegger/nvim-dap'),
    gh('rcarriga/nvim-dap-ui'),
    gh('theHamsta/nvim-dap-virtual-text'),
    gh('nvim-telescope/telescope-dap.nvim'),
}, { confirm = false })
