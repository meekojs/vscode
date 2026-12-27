import { definePrettier } from '@meekojs/prettier-plugin'

export default definePrettier({
	plugins: ['prettier-plugin-packagejson'],
	endOfLine: 'auto',
	overrides: [
		// The examples of the documentation are `html` fences in Meeko syntax: Prettier's HTML parser would change what they say.
		{
			files: '*.md',
			options: { embeddedLanguageFormatting: 'off' },
		},
	],
	printWidth: 800,
	semi: false,
	singleQuote: true,
	tabWidth: 2,
	useTabs: true,
})
