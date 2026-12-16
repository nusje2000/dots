local M = {}

local function typescript_major(root)
    local ok, lines = pcall(vim.fn.readfile, root .. '/node_modules/typescript/package.json')
    if not ok then
        return nil
    end

    return tonumber((vim.json.decode(table.concat(lines, '\n')).version or ''):match('^(%d+)'))
end

function M.lspconfig(server)
    return dofile(vim.api.nvim_get_runtime_file('lsp/' .. server .. '.lua', false)[1])
end

function M.when_version(root_dir, accepts)
    return function(bufnr, on_dir)
        root_dir(bufnr, function(root)
            if accepts(typescript_major(root)) then
                on_dir(root)
            end
        end)
    end
end

return M
