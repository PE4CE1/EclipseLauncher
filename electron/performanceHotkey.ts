import { DEFAULT_PERFORMANCE_HOTKEY } from '../src/services/performanceHotkey'

interface Shortcuts { register(key:string,callback:()=>void):boolean; unregister(key:string):void }
export class GlobalActionHotkey {
  private key=''
  private pending=false
  private lastActivated=-Infinity
  constructor(private shortcuts:Shortcuts,private run:()=>Promise<unknown>,private defaultKey:string,private label:string,private allowFunctionKey=false){}
  get binding(){return this.key}
  apply(value:unknown){
    const key=value===undefined?this.defaultKey:typeof value==='string'?value.trim():null
    if(key===null||key.length>80||key!==''&&!/^[A-Za-z0-9]+(?:\+[A-Za-z0-9]+)+$/.test(key)&&!(this.allowFunctionKey&&/^F(?:[1-9]|1\d|2[0-4])$/i.test(key)))throw new Error(`Invalid ${this.label} shortcut`)
    if(key.toLowerCase()===this.key.toLowerCase())return
    if(key){
      let registered=false
      try{registered=this.shortcuts.register(key,()=>{
        const now=Date.now()
        if(this.pending||now-this.lastActivated<300)return
        this.lastActivated=now;this.pending=true
        void Promise.resolve().then(this.run).catch(error=>console.warn(`[${this.label} hotkey]`,error)).finally(()=>{this.pending=false})
      })}catch{}
      if(!registered)throw new Error(`${this.label} shortcut is unavailable or already in use`)
    }
    const previous=this.key;this.key=key
    if(previous)this.shortcuts.unregister(previous)
  }
  stop(){if(this.key)this.shortcuts.unregister(this.key);this.key=''}
}

export class PerformanceOverlayHotkey extends GlobalActionHotkey {
  constructor(shortcuts:Shortcuts,toggle:()=>Promise<unknown>){super(shortcuts,toggle,DEFAULT_PERFORMANCE_HOTKEY,'Performance overlay')}
}
