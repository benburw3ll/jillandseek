import { Redirect, Route, Switch } from 'wouter'
import { Layout } from './Layout.tsx'
import { AddPost } from './pages/AddPost.tsx'
import { DogPage } from './pages/DogPage.tsx'
import { FindDog } from './pages/FindDog.tsx'
import { Home } from './pages/Home.tsx'
import { Listings } from './pages/Listings.tsx'
import { LostPosts } from './pages/LostPosts.tsx'
import { NotFound } from './pages/NotFound.tsx'
import { Sheet } from './pages/Sheet.tsx'
import { Sources } from './pages/Sources.tsx'

/** The site's routes. Each page is its own file in pages/. */
export function App() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Home} />
        {/* The search used to live at /find. An old link still lands on it. */}
        <Route path="/find">{() => <Redirect to="/" replace />}</Route>
        <Route path="/find/:id">
          {(p) => (/^[1-9]\d{0,15}$/.test(p.id) ? <FindDog key={p.id} id={Number(p.id)} /> : <NotFound />)}
        </Route>
        <Route path="/dogs/:id">
          {(p) => (/^[1-9]\d{0,15}$/.test(p.id) ? <DogPage key={p.id} id={Number(p.id)} /> : <NotFound />)}
        </Route>
        <Route path="/listings" component={Listings} />
        <Route path="/lost-posts" component={LostPosts} />
        <Route path="/sheet" component={Sheet} />
        <Route path="/lost-posts/add" component={AddPost} />
        <Route path="/sources" component={Sources} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  )
}
