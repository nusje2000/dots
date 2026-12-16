-- Intelephense owns code intelligence (it merges ide-helper stubs, phpactor doesn't);
-- phpactor stays for phpcs/phpstan diagnostics, rename and code actions.
return {
    root_markers = {'composer.lock', '.git'},
    on_init = function(client)
        local caps = client.server_capabilities
        caps.completionProvider = nil
        caps.hoverProvider = false
        caps.definitionProvider = false
        caps.signatureHelpProvider = nil
    end,
}
