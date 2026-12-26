// SDK-only unsigned candidate. Keep publisher keys outside this tree.
import {spawnSync} from 'node:child_process'
import {mkdir,mkdtemp,utimes,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT
if(!sdk)throw Error('Set ANDROID_HOME')
const tools=join(sdk,'build-tools','36.0.0')
const android=join(sdk,'platforms','android-36','android.jar')
export async function buildAndroid(files,out,slug,dexTimestamp){
  const src='channels/android',dest=out+'/android'
  const apk=slug+'-unsigned.apk'
  const exec=(cmd,...args)=>{
    const child=spawnSync(cmd,args,{stdio:'inherit',windowsHide:true})
    if(child.error)throw child.error
    if(child.status!==0)throw Error(cmd+' failed')
  }
  await mkdir(dest+'/classes',{recursive:true})
  // Keep the original HTML and Vite hashes. Android's AssetManager opens these
  // by basename, so do not nest the web assets/ path inside the APK assets/.
  const assets=await mkdtemp(join(dest,'web-'))
  for(const [name,bytes] of Object.entries(files)){
    const file=name.replace(/^assets\//,'')
    if(!/^[\w-]+\.(html|js|css|svg)$/.test(file))throw Error('Invalid Android asset '+name)
    await writeFile(join(assets,file),bytes,{flag:'wx'})
  }
  exec('javac','-encoding','UTF-8','--release','11','-classpath',android,'-d',dest+'/classes',src+'/MainActivity.java')
  exec('jar','cf',dest+'/code.jar','-C',dest+'/classes','.')
  exec('java','-cp',join(tools,'lib','d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',android,'--output',dest,dest+'/code.jar')
  const aapt=join(tools,'aapt2')
  exec(aapt,'compile','--dir',src+'/res','-o',dest+'/res.zip')
  exec(aapt,'link','-I',android,'--min-sdk-version','26','--target-sdk-version','36',
       '--manifest',src+'/AndroidManifest.xml','-A',assets,'-o',dest+'/base.apk',dest+'/res.zip')
  // jar records this file's local DOS time in the APK. Keep the published
  // unsigned candidate reproducible even when the rebuild date changes.
  const when=new Date(dexTimestamp)
  await utimes(dest+'/classes.dex',when,when)
  exec('jar','uf',dest+'/base.apk','-C',dest,'classes.dex')
  exec(join(tools,'zipalign'),'-f','4',dest+'/base.apk',out+'/'+apk)
  exec(join(tools,'zipalign'),'-c','4',out+'/'+apk)
  return apk
}
