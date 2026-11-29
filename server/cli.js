/* Maintenance from the shell:
     node server/cli.js backup [file]
   In Docker: docker compose exec -T tabletennis-scorer node server/cli.js backup */
import {join, dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync, existsSync} from 'node:fs';
import {openDb} from './db.js';

const dataDir=process.env.DATA_DIR||join(dirname(fileURLToPath(import.meta.url)),'..','data');
mkdirSync(dataDir,{recursive:true});
const [cmd,arg]=process.argv.slice(2);
const die=m=>{console.error(m); process.exit(1);};
const db=openDb(join(dataDir,'tabletennis.db'));

switch(cmd){
  case 'backup':{
    const stamp=new Date().toISOString().replace(/[:T]/g,'-').slice(0,19);
    const file=resolve(arg||join(dataDir,`backup-${stamp}.db`));
    if(existsSync(file)) die(`${file} already exists`);
    db.prepare('VACUUM INTO ?').run(file);
    console.log(`Backed up to ${file}`);
    break;
  }
  default:
    die('Commands: backup [file]');
}
db.close();
