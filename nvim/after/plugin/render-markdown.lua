require('render-markdown').setup({
    completions = { lsp = { enabled = true } },
    checkbox = {
        enabled = true,
        unchecked = {
            icon = '󰄱 ',
        },
        checked = {
            icon = '󰱒 ',
        },
    },
})
