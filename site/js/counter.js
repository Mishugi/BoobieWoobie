const POP_MS = 220, POP_PX = 8;

function counter(id) {
  const tag = document.getElementById(id);
  let count = 0;
  return () => {
    tag.firstElementChild.textContent = (++count).toLocaleString("en-US");
    tag.animate([{ transform: "translateX(-" + POP_PX + "px)" }, { transform: "none" }],
                { duration: POP_MS, easing: "ease-out" });
  };
}

export const addBoink = counter("boinks");
export const addJiggle = counter("jiggles");
