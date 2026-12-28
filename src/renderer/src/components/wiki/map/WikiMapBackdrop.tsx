import { memo } from 'react'
import { regionTone } from './wiki-map-layout'

/** One outline per entry of MAP_SLOTS, in its order. */
const LOBES = [
  'M284 177C265 97 383 50 488 47C591 40 685 80 699 153C707 198 666 246 593 279C519 312 445 301 384 280C326 260 298 224 284 177Z',
  'M388 284C432 303 477 312 527 309C566 306 606 287 620 293C622 346 674 361 697 397C720 435 699 479 669 510C625 555 555 566 493 561C423 553 352 520 338 463C322 407 359 350 388 284Z',
  'M282 117C214 123 129 178 86 247C49 306 52 366 95 404C133 439 214 438 282 405C347 374 395 321 371 273C351 238 303 226 293 176C290 158 292 140 282 117Z',
  'M708 125C778 116 870 170 916 239C950 293 947 344 912 380C865 422 774 416 704 385C654 357 609 313 627 276C650 243 697 208 707 166C711 153 710 138 708 125Z',
  'M713 399C749 411 800 425 856 415C900 404 928 420 924 466C917 531 865 581 799 608C747 630 676 608 664 572C655 543 691 516 711 470C724 444 721 419 713 399Z',
  'M88 408C137 448 206 448 267 423C289 412 319 404 331 422C326 466 341 500 383 530C375 571 305 599 234 586C152 569 82 511 75 455C72 437 77 418 88 408Z',
  'M486 583C532 557 585 573 639 557C662 610 713 631 770 625C761 663 724 698 674 707C610 717 533 702 491 674C449 647 447 608 486 583Z'
]
const STEM =
  'M514 552C557 545 595 541 633 535C642 581 604 620 611 669L623 724C609 737 588 732 576 718L550 657C537 626 504 613 491 584Z'

/** Decoration only: pages are placed by the layout, so another look replaces this file and MAP_SLOTS. */
export const WikiMapBackdrop = memo(function WikiMapBackdrop({ plain }: { plain?: boolean }) {
  return (
    <>
      <path d={STEM} fill="var(--muted)" stroke="var(--border)" />
      {LOBES.map((path, region) => (
        <path
          key={path}
          d={path}
          fill={
            plain
              ? 'var(--muted)'
              : `color-mix(in srgb, ${regionTone(region)} 12%, var(--background))`
          }
          stroke={
            plain ? 'var(--border)' : `color-mix(in srgb, ${regionTone(region)} 26%, var(--border))`
          }
          strokeWidth={plain ? 8 : 2}
        />
      ))}
    </>
  )
})
