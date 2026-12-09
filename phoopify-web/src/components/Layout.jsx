import React from 'react'
import Navbar from './Navbar'
import Footer from './Footer'
import { ServerWakeNotice } from './ServerWakeNotice'

const Layout = ({children}) => {
  return (
    <div 
    className='flex flex-col min-h-svh bg-base-200 text-base-content'>

    <Navbar/>
    <main className='mx-auto w-full max-w-7xl flex-1 px-4 py-8 
    md:px-6 md:py-10
    '>
        <ServerWakeNotice/>
        {children}
    </main>
<Footer/>
    </div>
  )
}

export default Layout