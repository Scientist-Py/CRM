import React from "react";

export function CafeBrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Chapter One Cafe"
    >
      <rect width="36" height="36" rx="9" fill="#008069" />
      <path
        d="M9 14.5C9 13.6716 9.67157 13 10.5 13H22.5C23.3284 13 24 13.6716 24 14.5V19.5C24 23.0899 21.0899 26 17.5 26H15.5C11.9101 26 9 23.0899 9 19.5V14.5Z"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <path
        d="M24 15H25.75C27.2688 15 28.5 16.2312 28.5 17.75C28.5 19.2688 27.2688 20.5 25.75 20.5H24"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M14 9.5C14 8.7 14.8 8.3 15.2 7.5M18.5 9.5C18.5 8.7 19.3 8.3 19.7 7.5"
        stroke="#D9FDD3"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
