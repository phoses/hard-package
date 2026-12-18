import { readFileSync, writeFileSync } from 'node:fs'

const read = (file) => readFileSync(file, 'utf8')
const asset = (path) => 'dist' + path
const notices = ['three', '@fontsource/nunito', '@fontsource/lilita-one']
  .map((pkg) => pkg + '\n' + read('node_modules/' + pkg + '/LICENSE'))
  .join('\n\n')
const result = read('dist/index.html')
  .replace(
    /src="(\/assets\/[^"]+\.mp3)"/,
    (_, path) => 'src="data:audio/mpeg;base64,' + readFileSync(asset(path)).toString('base64') + '"',
  )
  .replace(
    /href="(\/assets\/[^"]+\.svg)"/,
    (_, path) =>
      'href="data:image/svg+xml;base64,' + readFileSync(asset(path)).toString('base64') + '"',
  )
  .replace(/<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/, (_, path) => {
    const css = read(asset(path)).replace(
      /url\((\/assets\/[^)]+\.(woff2?))\)/g,
      (_, font, type) =>
        'url(data:font/' + type + ';base64,' + readFileSync(asset(font)).toString('base64') + ')',
    )
    return '<style>' + css + '</style>'
  })
  .replace(
    /<script type="module"[^>]+src="([^"]+)"><\/script>/,
    (_, path) =>
      '<script type="module">' + read(asset(path)).replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace(
    '</body>',
    () => '<template id="licenses">' + notices.replaceAll('<', '&lt;') + '</template></body>',
  )
if (
  !result.includes('<style>') ||
  !result.includes('data:audio/mpeg;base64,') ||
  !result.includes('data:image/svg+xml;base64,') ||
  !result.includes('<script type="module">') ||
  result.includes('src="/assets/')
)
  throw new Error('Standalone build has unbundled assets')
writeFileSync('dist/Hard Package.html', result)
