export function Button({className='',variant='secondary',type='button',...props}){
  return <button type={type} className={`control control--${variant} ${className}`} {...props}/>
}
