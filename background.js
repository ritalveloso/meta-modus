const backgroundSketch = (p) => {

    const NUM_BLOBS = 7;
    let blobs = [];

    const bg = "#D573CC";

    const palette = [
        "#AE18C8",
        "#D573CC",
        "#DF8BCD",
        "#ECA8CF",
        "#FFD6D1"
    ];

    p.setup = function () {

        let canvas = p.createCanvas(p.windowWidth, p.windowHeight);
        canvas.parent("background-container");

        p.pixelDensity(1);
        p.frameRate(30);

        for (let i = 0; i < NUM_BLOBS; i++) {

            blobs.push(new Blob(
                p.random(p.width),
                p.random(p.height),
                p.random(250, 550),
                palette[i % palette.length],
                p.random(1000)
            ));
        }

        p.frameRate(24);
    };

    p.draw = function () {

        p.background(bg);

        p.blendMode(p.ADD);

        for (let b of blobs) {
            b.update();
            b.display();
        }

        p.blendMode(p.BLEND);
    };

    class Blob {

        constructor(x, y, radius, c, seed) {

            this.x = x;
            this.y = y;
            this.radius = radius;
            this.c = p.color(c);
            this.seed = seed;
            this.t = 0;
        }

        update() {

            this.t += 0.03;

            this.x += p.map(
                p.noise(this.seed, this.t),
                0, 1, -0.7, 0.7
            );

            this.y += p.map(
                p.noise(this.seed + 100, this.t),
                0, 1, -0.7, 0.7
            );

            this.x = p.constrain(
                this.x,
                -this.radius / 2,
                p.width + this.radius / 2
            );

            this.y = p.constrain(
                this.y,
                -this.radius / 2,
                p.height + this.radius / 2
            );
        }

        display() {

            p.noStroke();

            let layers = 35;

            for (let j = layers; j > 0; j--) {

                let r = this.radius * j / layers;
                let alpha = 2.5;

                p.fill(
                    p.red(this.c),
                    p.green(this.c),
                    p.blue(this.c),
                    alpha
                );

                p.beginShape();

                for (let a = 0; a <= 360; a += 5) {

                    let angle = p.radians(a);

                    let n = p.noise(
                        p.cos(angle) * 1.2 + this.seed,
                        p.sin(angle) * 1.2 + this.seed,
                        this.t * 0.6
                    );

                    let distortion = p.map(
                        n, 0, 1, 0.75, 1.25
                    );

                    let px = this.x +
                        p.cos(angle) * r * distortion;

                    let py = this.y +
                        p.sin(angle) * r * distortion;

                    p.vertex(px, py);
                }

                p.endShape(p.CLOSE);
            }
        }
    }

    p.windowResized = function () {
        p.resizeCanvas(p.windowWidth, p.windowHeight);
    };
};

new p5(backgroundSketch);