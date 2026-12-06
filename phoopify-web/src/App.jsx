import { useAuth } from '@clerk/react'
import React from 'react'
import PageLoader from './components/PageLoader'
import Layout from './components/Layout'

const App = () => {
  const {isLoaded} = useAuth()

  if(!isLoaded) return <PageLoader/>
  return (
   <Layout>
    
   </Layout>
  )
}

export default App