import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('standalone bundle retains exact embedded script and style content with valid CSP hashes',()=>{
 const base=new URL('../',import.meta.url);
 const build=spawnSync(process.execPath,[fileURLToPath(new URL('build.mjs',base))],{encoding:'utf8'});assert.equal(build.status,0,build.stderr);
 const html=readFileSync(new URL('repo-to-resume.html',base),'utf8');
 const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1],style=html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
 assert.ok(script&&style);
 for(const part of [script,style])assert.ok(html.includes("'sha256-"+createHash('sha256').update(part).digest('base64')+"'"));
 assert.doesNotMatch(script,/^import |^export /m);
 const checked=spawnSync(process.execPath,['--input-type=module','--check'],{input:script,encoding:'utf8'});assert.equal(checked.status,0,checked.stderr);
});
