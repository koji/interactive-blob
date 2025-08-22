import React from 'react';
import { BlobCanvas } from './three/Blob';

export default function App() {
  return (
    <div className="app">
      <h1>Interactive Blob</h1>
      <BlobCanvas />
    </div>
  );
}