local typescript = require('nusje2000.typescript')

-- TypeScript 7+ ships no tsserver.js, so ts_ls would silently fall back to Mason's bundled TypeScript.
return {
    root_dir = typescript.when_version(typescript.lspconfig('ts_ls').root_dir, function(major)
        return major == nil or major < 7
    end),
}
