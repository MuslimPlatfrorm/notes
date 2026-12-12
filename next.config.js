/** @type {import('next').NextConfig} */
module.exports = {
  webpack: (config) => {
    config.resolve.alias.canvas = false; // pdf.js без этого ругается на модуль canvas
    return config;
  },
};