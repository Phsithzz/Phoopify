import { useAuth } from '@clerk/react'
import React from 'react'
import PageLoader from './components/PageLoader'
import Layout from './components/Layout'
import { Routes,Route, Navigate } from 'react-router'
import HomePage from './pages/HomePage'
import CartPage from './pages/CartPage'
import OrdersPage from './pages/OrdersPage'

const App = () => {
  const {isLoaded, isSignedIn} = useAuth()

  if(!isLoaded) return <PageLoader/>
  return (
   <Layout>
    <Routes>
    <Route path='/' element={<HomePage/>}/>
    <Route path='/cart' element={<CartPage/>}/>
    <Route path='/orders' element={isSignedIn ? <OrdersPage/> : <Navigate to={"/"} replace/>}/>
    </Routes>
   </Layout>
  )
}

export default App