import { Listing, PostRead, type SavedPostBody, SavePostsResult } from '@jillandseek/core'
import { deleteJson, postJson } from './client.ts'

// Saved posts (ADR-0009): a post the owner pastes in is read by rule on the server, checked by the
// owner, then saved as a listing and searched at once.

/** POST /api/posts/read: what one post's words give. Nothing is stored. */
export function readPostWords(text: string): Promise<PostRead> {
  return postJson('/posts/read', { text }, PostRead)
}

/** POST /api/posts: saves one post (or a look's batch) and answers per post what became of it. */
export function savePosts(posts: SavedPostBody[]): Promise<SavePostsResult> {
  return postJson('/posts', { posts }, SavePostsResult)
}

/** POST /api/posts/:id/reunited: takes a saved post off every search, with its pairs and matches. */
export function markReunited(id: number): Promise<Listing> {
  return postJson(`/posts/${id}/reunited`, {}, Listing)
}

/** DELETE /api/posts/:id: deletes a saved post, and its pairs and matches with it. */
export function deletePost(id: number): Promise<void> {
  return deleteJson(`/posts/${id}`, null)
}
