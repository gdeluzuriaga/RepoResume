import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const css=read('styles.css');
const js=['core.mjs','fixtures.mjs','profile.mjs','word.mjs','app.mjs'].map(name=>read(name).replace(/^import .*;\s*$/gm,'').replace(/^export /gm,'')).join('\n');
if(/<\/script/i.test(js)||/<\/style/i.test(css))throw Error('Unsafe inline closing tag.');
const hash=s=>createHash('sha256').update(s).digest('base64');
const csp="default-src 'none'; script-src 'sha256-"+hash(js)+"'; style-src 'sha256-"+hash(css)+"'; connect-src https://api.github.com; img-src data:; object-src 'none'; base-uri 'none'; form-action 'none'";
const standalone=read('index.html')
  .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,'<meta http-equiv="Content-Security-Policy" content="'+csp+'">')
  .replace('<link rel="stylesheet" href="styles.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="app.mjs"></script>',()=>'<script type="module">'+js+'</script>');
writeFileSync(new URL('repo-to-resume.html',import.meta.url),standalone);
