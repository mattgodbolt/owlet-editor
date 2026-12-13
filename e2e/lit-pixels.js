// Run in the page, for a screen drawn in 2D.
export const litPixels = () => {
    const canvas = document.querySelector(".screen");
    const {data} = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] || data[i + 1] || data[i + 2]) lit++;
    return lit;
};
