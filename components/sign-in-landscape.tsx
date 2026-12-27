/* The foreground and horizon stay on a single artboard at every breakpoint.
   No external assets, motion or interactive elements in this illustration. */
export function SignInLandscape() {
  return <svg className="entry-landscape" viewBox="0 0 960 800" width="960" height="800"
    focusable="false" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="desert-sky" x2="0" y2="1">
        <stop stopColor="#10213f"/><stop offset=".24" stopColor="#203656"/>
        <stop offset=".53" stopColor="#765070"/><stop offset=".78" stopColor="#ed774e"/>
        <stop offset="1" stopColor="#ffbc75"/>
      </linearGradient>
      <linearGradient id="desert-sun" x2="0" y2="1">
        <stop stopColor="#ffde9e"/><stop offset=".66" stopColor="#ffad53"/><stop offset="1" stopColor="#ff7844"/>
      </linearGradient>
      <linearGradient id="desert-plain" x2="0" y2="1">
        <stop stopColor="#ff9957"/><stop offset="1" stopColor="#a33429"/>
      </linearGradient>
      <path id="saguaro" d="M-9 0 -12-106Q-41-108-41-137V-183C-41-194-29-195-29-183L-28-147Q-26-125-12-124L-11-222C-10-240 10-239 11-222L12-162Q33-164 33-193V-210C34-219 44-219 45-210L46-181Q46-148 12-145L9 0Z"/>
      <path id="yucca" d="M-21 0Q-44-7-57-13Q-37-10-22-11L-49-32Q-27-24-13-14L-28-50Q-10-29-7-22L-8-63L2-31L19-71L13-30L35-46L20-18L48-34L29-12L57-12L19 0Z"/>
      <pattern id="desert-lines" width="8" height="5" patternUnits="userSpaceOnUse">
        <path d="M0 2.5H8" stroke="#ffe6a9" strokeWidth="1"/>
      </pattern>
    </defs>
    <path fill="url(#desert-sky)" d="M0 0h960v475H0z"/>
    <g fill="#fff0cc">
      <circle cx="839" cy="93" r="1.7"/><circle cx="722" cy="137" r="1.3"/>
      <circle cx="564" cy="193" r="1.6"/><circle cx="301" cy="215" r="1.4"/>
      <path d="m805 147 1.5 7.5L814 156l-7.5 1.5L805 165l-1.5-7.5L796 156l7.5-1.5Z"/>
    </g>
    <circle fill="url(#desert-sun)" cx="666" cy="344" r="141"/>
    <path fill="url(#desert-lines)" opacity=".33" d="M525 344a141 141 0 0 0 282 0Z"/>
    <g fill="#ffbd82" opacity=".52">
      <path d="M960 273H746l146-6 68-8zM805 286l155-3v4zM359 315l202-6 92 6zM0 255l126 7 201 4H0z"/>
      <path d="m410 365 191-5 86 5zM891 339H739l176-5z"/>
    </g>
    <path fill="#c4543d" d="M0 357 217 331 336 381 440 395 459 386 483 388 510 379 529 380 561 364 584 369 603 385 631 391 646 388 684 404 716 391 744 383 771 370 788 375 860 334 960 315V514H0Z"/>
    <path fill="#843d4b" d="M0 258 47 272 55 281 87 274 133 292 198 298 221 311 257 311 269 326 285 330 296 342 350 358 387 391 428 399 439 411 521 429 578 431 612 439 660 439 704 417 759 401 772 388 784 387 801 376 834 361 843 345 865 346 872 337 917 324 939 303 960 296V508H0Z"/>
    <path fill="#ed7240" d="m198 298 23 13 33 1 12 19 19 8 20 20 44 3 38 29 41 8-61 5-22-14-39-7-28-26-36-17-10-14-17-6ZM764 401l33-19 33-17 13-20 20 3 12-9-5 12-29 9-8 21z"/>
    <path fill="#482f47" d="M0 304 41 325 112 321 126 340 172 360 225 381 269 377 303 382 325 399 350 403 365 414 411 421 461 433 488 451 776 463 908 385 960 390V542H0Z"/>
    <path fill="#943740" d="M960 351 922 364 883 394 861 395 819 424 751 436 708 451 653 459 498 461 372 476 692 514 960 468Z"/>
    <path fill="url(#desert-plain)" d="M0 488 204 475 415 461 597 451 772 459 960 442V800H0Z"/>
    <path fill="#e76235" d="M0 453 348 464 563 472 273 497 0 517ZM960 470 747 486 651 488 822 491 960 508ZM206 536l284 24-234 8Z"/>
    <path fill="#733347" d="m0 421 280 37 174 9-147 4-211 41-96 1ZM960 481l-244 43 152 4-114 21 206-29ZM222 495l121-9-81 16-126 10Z"/>
    <path fill="#342840" d="m0 470 246 43 199 9-234 53 69 13L0 683ZM960 420l-104 27-143 17 151-4 96 6z"/>
    <path fill="#19243c" d="M0 478q148 26 197 58l87 1 56 19 270 36 150 59 45 149H0Z"/>
    <path fill="#19243c" d="M960 498l-220 46-198 50 80 206h338Z"/>
    <g fill="#19243c">
      <use href="#saguaro" transform="translate(855 527) scale(-.5 .5)"/>
      <use href="#saguaro" transform="translate(773 553) scale(.23)"/>
      <use href="#saguaro" transform="translate(336 547) scale(-.22 .22)"/>
      <use href="#yucca" transform="translate(232 548) scale(.6)"/>
    </g>
    <path fill="#fcac5d" d="M613 452C529 465 722 475 554 491S459 532 638 555 922 640 660 800H180C629 668 803 639 603 579S424 496 551 486 540 463 613 452Z"/>
    <path fill="#4d3540" d="M611 452C535 466 711 475 554 490S459 534 632 557 908 650 637 800H209C623 672 824 637 603 577S426 498 551 487 544 463 611 452Z"/>
    <path fill="#ffd88b" d="M579 458q-3 3 4 5l4 1q-8-3-5-6ZM603 471q12 4-1 8l3 1q13-4 2-9ZM557 488l-40 6-4 2 41-6ZM469 506q-10 9 2 17l6 1q-14-9-4-19ZM529 544l61 15 8-1-62-15ZM682 580q33 13 39 28l11-2q-6-15-40-29ZM690 649q-24 17-89 40l22 2q57-20 82-41ZM532 720 332 800h75l153-79Z"/>
    <path fill="#0c1930" d="m0 537 109 29 109 12 45 21 80 4 128 42 66 6-143 34-100 62L0 800ZM960 562l-104 45-67 100-75 93h246Z"/>
    <g fill="#0c1930">
      <use href="#saguaro" transform="translate(127 609) scale(1.3)"/>
      <use href="#saguaro" transform="translate(59 572) scale(-.53 .53)"/>
      <use href="#yucca" transform="translate(289 634)"/>
      <use href="#yucca" transform="translate(925 629) scale(1.3)"/>
    </g>
    <path stroke="#ff9957" d="M140 333l1 80m44-74q6 64-38 75m707-2q4-6 5 5" fill="none" strokeWidth="2"/>
  </svg>;
}
