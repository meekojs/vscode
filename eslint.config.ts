import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint(
	{
		// `unused-imports` reports the parameter names of types (meekojs/meeko#955); `@typescript-eslint/no-unused-vars` covers unused imports too.
		unusedImports: false,
		rules: {
			// The options of `@meekojs/eslint-plugin` for this rule, which only apply with `unusedImports`.
			'@typescript-eslint/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					caughtErrorsIgnorePattern: '^_',
					destructuredArrayIgnorePattern: '^_',
					ignoreRestSiblings: true,
					varsIgnorePattern: '^_',
				},
			],
		},
		ignores: ['**/artifacts/**', '**/.vscode-test/**'],
	},
	{
		name: 'meeko-vscode/defaults',
		rules: { 'no-control-regex': 'off' },
	},
	{
		name: 'meeko-vscode/source-imports',
		files: ['src/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['./*.js', './**/*.js', '../*.js', '../**/*.js'],
							message: 'Use extensionless relative imports in TypeScript source; the build adds ESM extensions.',
						},
					],
				},
			],
		},
	},
	{
		// CommonJS entry points (the VS Code test host) load their dependencies with require().
		name: 'meeko-vscode/commonjs',
		files: ['**/*.cjs'],
		languageOptions: { globals: { __dirname: 'readonly' }, sourceType: 'commonjs' },
	},
)
