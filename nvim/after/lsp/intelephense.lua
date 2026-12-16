return {
    root_markers = {'composer.lock', '.git'},
    settings = {
        intelephense = {
            files = {
                -- October's Builder/Model are replaced by generic copies in <project>/.ide-helper/october/.
                exclude = {
                    '**/.git/**', '**/.svn/**', '**/.hg/**', '**/CVS/**', '**/.DS_Store/**',
                    '**/node_modules/**', '**/bower_components/**', '**/vendor/**/{Tests,tests}/**',
                    '**/.history/**', '**/vendor/**/vendor/**',
                    '**/vendor/october/rain/src/Database/Builder.php',
                    '**/vendor/october/rain/src/Database/Model.php',
                },
            },
        },
    },
}
