local typescript = require('nusje2000.typescript')
local find_project = typescript.when_version(typescript.lspconfig('ts_ls').root_dir, function(major)
    return major ~= nil and major >= 7
end)

local tsc = typescript.lspconfig('tsc')

return {
    cmd = tsc.cmd,
    root_dir = function(bufnr, on_dir)
        find_project(bufnr, function()
            tsc.root_dir(bufnr, on_dir)
        end)
    end,
}
