import {GlassLayer} from '@/components/liquid-glass/glass-layer'

export function Button({className='',variant='secondary',type='button',glass=false,children,disabled,...props}){
  const liquid=glass||variant==='primary'
  return <button type={type} disabled={disabled} className={`control control--${variant} ${liquid?'control-glass':''} ${className}`} {...(liquid?{'data-glass-host':''}:{})} {...props}>
    {liquid&&<GlassLayer surface="liquid" material={variant==='primary'?'tinted':'clear'} tint={variant==='primary'?undefined:.76} optics={{rimShine:.58,borderAlpha:.25}} disabled={disabled} pull={false}/>}
    {liquid?<span className="control-content">{children}</span>:children}
  </button>
}
