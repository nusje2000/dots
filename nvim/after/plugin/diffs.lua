local colors = require('nusje2000.diffcolors')
local ok, highlight_groups = pcall(require, 'diffs.runtime.highlight_groups')
if not ok then
    return
end

local apply = highlight_groups.apply

highlight_groups.apply = function(...)
    local result = apply(...)
    vim.api.nvim_set_hl(0, 'DiffsAdd', { bg = colors.line_insert })
    vim.api.nvim_set_hl(0, 'DiffsDelete', { bg = colors.line_delete })
    vim.api.nvim_set_hl(0, 'DiffsAddText', { bg = colors.char_insert })
    vim.api.nvim_set_hl(0, 'DiffsDeleteText', { bg = colors.char_delete })
    return result
end
