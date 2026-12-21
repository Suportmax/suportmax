/* Gera a versão do sistema a partir dos arquivos (hash) e grava em
   versao.js e no sw.js. Rode antes de publicar qualquer atualização:

     node distribuidora-bebidas/tools/gerar-versao.mjs

   Mudou qualquer arquivo do sistema, a versão muda, o aparelho percebe
   a atualização, baixa e recarrega sozinho. Não edite versao.js na mão. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = join(dirname(fileURLToPath(import.meta.url)), '..');
const arquivos = [
  'index.html', 'styles.css', 'app.js', 'logic.js',
  'manifest.webmanifest', 'img/fotos.js', 'img/logo.svg', 'img/icone-caneca.svg',
  'vendor/supabase.js', 'vendor/qrcode.min.js'
];

const hash = createHash('sha256');
for (const arquivo of arquivos) {
  hash.update(arquivo);
  hash.update(readFileSync(join(pasta, arquivo)));
}
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
const versao = hoje.replaceAll('-', '.') + '-' + hash.digest('hex').slice(0, 8);

writeFileSync(join(pasta, 'versao.js'),
  '/* Versão do sistema — gerado por tools/gerar-versao.mjs, não edite na mão. */\n' +
  "window.BEBIDAS_VERSAO = '" + versao + "';\n");

const caminhoSw = join(pasta, 'sw.js');
const sw = readFileSync(caminhoSw, 'utf8');
const novoSw = sw.replace(/const VERSAO_APP = '[^']*';/, "const VERSAO_APP = '" + versao + "';");
if (novoSw === sw && !sw.includes("'" + versao + "'")) {
  throw new Error('Não achei VERSAO_APP no sw.js para atualizar.');
}
writeFileSync(caminhoSw, novoSw);
console.log('Versão do sistema:', versao);
