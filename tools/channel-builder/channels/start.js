// This is the platform frame, never the site's account or payment client.
(async()=>{
  const entry=document.currentScript.dataset.entry
  const status=document.querySelector('#channel-status')
  const bridge=window.vkBridge
  let timer
  try{
    let hidden=false
    const visibility=()=>{
      const paused=hidden||document.hidden
      document.body.inert=paused
      // A native bridge may hide the game while the document is still visible.
      if(paused)window.dispatchEvent(new Event('xsen-channel-pause'))
    }
    bridge.subscribe(({detail})=>{
      if(detail.type==='VKWebAppViewHide')hidden=true
      else if(detail.type==='VKWebAppViewRestore')hidden=false
      else return
      visibility()
    })
    document.addEventListener('visibilitychange',visibility)
    const response=await Promise.race([
      bridge.send('VKWebAppInit'),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Platform timeout')),12000)})
    ])
    if(response?.result!==true)throw Error('Platform unavailable')
    await import(entry)
    visibility()
    status.remove()
    document.documentElement.removeAttribute('data-pending')
  }catch{
    status.textContent='Не удалось открыть игру. Вернитесь в приложение площадки и запустите её ещё раз.'
  }finally{clearTimeout(timer)}
})()
