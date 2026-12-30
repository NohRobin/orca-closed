import { useEffect, useEffectEvent, type RefObject } from 'react'
import { geometryOf, type ScrollGeometry } from './native-chat-autoscroll'

export function useNativeChatTranscriptResize({
  scrollRef,
  contentRef,
  isVisibleRef,
  observeResize,
  followingRef,
  readerClickedRef,
  onShrink,
  scrollToEndWhenMeasurable,
  syncScrollState
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
  isVisibleRef: RefObject<boolean>
  observeResize: (geometry: ScrollGeometry) => void
  followingRef: RefObject<boolean>
  /** Set by each click in the transcript, before the clicked row's own handler. */
  readerClickedRef: RefObject<boolean>
  /** The content got shorter, as when a row closes: no scroll event need follow. */
  onShrink: () => void
  scrollToEndWhenMeasurable: () => void
  syncScrollState: (knownGeometry?: ScrollGeometry) => ScrollGeometry | null
}) {
  const shrunk = useEffectEvent(onShrink)
  useEffect(() => {
    const element = scrollRef.current
    if (!element || typeof ResizeObserver === 'undefined') {
      return
    }
    const onClick = (): void => {
      readerClickedRef.current = true
    }
    element.addEventListener('click', onClick, true)
    let height = element.scrollHeight
    const observer = new ResizeObserver(() => {
      if (!isVisibleRef.current) {
        return
      }
      observeResize(geometryOf(element))
      if (element.scrollHeight < height) {
        shrunk()
      }
      height = element.scrollHeight
      // Growth, an opened row included, keeps a following reader at the end.
      if (followingRef.current) {
        scrollToEndWhenMeasurable()
      }
      syncScrollState()
    })
    // Observe content growth as well as viewport reflows; fixed viewport size misses streaming height changes.
    observer.observe(element)
    if (contentRef.current) {
      observer.observe(contentRef.current)
      // Its padded frame's border box too: end room a floating worker pill reserves is padding.
      const frame = contentRef.current.parentElement
      if (frame && frame !== element) {
        observer.observe(frame, { box: 'border-box' })
      }
    }
    return () => {
      element.removeEventListener('click', onClick, true)
      observer.disconnect()
    }
  }, [
    contentRef,
    scrollRef,
    scrollToEndWhenMeasurable,
    syncScrollState,
    isVisibleRef,
    observeResize,
    followingRef,
    readerClickedRef
  ])
}
