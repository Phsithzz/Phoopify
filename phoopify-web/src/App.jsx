import { useAuth } from '@clerk/react'
import React from 'react'
import PageLoader from './components/PageLoader'
import Layout from './components/Layout'
import { Routes,Route } from 'react-router'
import HomePage from './pages/HomePage'

const App = () => {
  const {isLoaded} = useAuth()

  if(!isLoaded) return <PageLoader/>
  return (
   <Layout>
    <Routes>
    <Route path='/' element={<HomePage/>}/>
    </Routes>
   </Layout>
  )
}

export default App