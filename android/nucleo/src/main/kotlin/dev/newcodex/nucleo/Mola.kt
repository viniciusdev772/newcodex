package dev.newcodex.nucleo

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * A física do motor de animação do app, sem nada do Android: `app/Movimento.kt` a liga aos quadros da tela.
 *
 * Uma mola não tem duração: tem para onde ir. Por isso dá para mudar o destino no meio do caminho sem tranco, a partir de onde está e com a velocidade que
 * tem. `amortece`: 1 chega sem passar do ponto, menos que isso balança. `rigidez`: quanto maior, mais rápida. Os valores são os do Material 3 Expressive.
 */
class Mola(val amortece: Double, val rigidez: Double) {
    private val w = sqrt(rigidez)
    /** A frequência natural: diz que velocidade ainda se nota perto do fim. */
    val ritmo get() = w

    /** Onde o corpo está `dt` segundos depois. É a solução exata, e não uma soma de passinhos: um quadro atrasado chega ao mesmo lugar que dois no tempo certo. */
    fun anda(c: Massa, dt: Double) {
        val x = c.onde - c.alvo; val v = c.velocidade
        if (amortece < 1) {
            val wd = w * sqrt(1 - amortece * amortece); val e = exp(-amortece * w * dt); val b = (v + amortece * w * x) / wd; val co = cos(wd * dt); val se = sin(wd * dt)
            val novo = e * (x * co + b * se)
            c.velocidade = e * (wd * (b * co - x * se)) - amortece * w * novo; c.onde = c.alvo + novo
        } else if (amortece == 1.0) {
            val e = exp(-w * dt); val b = v + w * x
            c.onde = c.alvo + (x + b * dt) * e; c.velocidade = (v - w * b * dt) * e
        } else {
            val raiz = sqrt(amortece * amortece - 1); val r1 = -w * (amortece - raiz); val r2 = -w * (amortece + raiz); val b = (v - r1 * x) / (r2 - r1); val a = x - b; val e1 = exp(r1 * dt); val e2 = exp(r2 * dt)
            c.onde = c.alvo + a * e1 + b * e2; c.velocidade = a * r1 * e1 + b * r2 * e2
        }
    }
    companion object {
        /** Pelo tempo de uma volta inteira, em segundos, que é mais fácil de imaginar que a rigidez. */
        fun de(responde: Double, amortece: Double = 1.0) = Mola(amortece, (2 * PI / responde).pow(2))
    }
}

/**
 * O que se move: onde está, com que velocidade e para onde vai. `folga`: a menor diferença que ainda se vê. `piso`: uma parede, para o que não pode passar
 * dali. Uma mola que não balança também passa do alvo quando é jogada com força na direção dele.
 */
class Massa(var onde: Double, private val folga: Double, private val piso: Double = Double.NEGATIVE_INFINITY) {
    var velocidade = 0.0
    var alvo = onde
    /** Anda e diz se ainda falta. Ao chegar, para exatamente no alvo. */
    fun anda(m: Mola, dt: Double): Boolean {
        m.anda(this, dt)
        if (onde < piso) { onde = piso; velocidade = maxOf(0.0, velocidade) }
        if (abs(onde - alvo) < folga && abs(velocidade) < folga * m.ritmo) { onde = alvo; velocidade = 0.0; return false }
        return true
    }
}

/** As contas de um gesto. */
object Gesto {
    /**
     * Quanto algo solto com esta velocidade (por segundo) ainda andaria até parar. Decidir por onde ele *chegaria*, e não por onde foi solto, é o que faz um
     * empurrão curto e rápido valer. É a conta da rolagem do iPhone ("Designing Fluid Interfaces", WWDC 2018).
     */
    fun projeta(velocidade: Double, freio: Double = 0.998) = velocidade / 1000 * freio / (1 - freio)
    /** Puxar além do limite: anda cada vez menos e nunca passa de `tamanho`. Um fim seco parece defeito. */
    fun resiste(quanto: Double, tamanho: Double, elastico: Double = 0.55): Double = if (tamanho <= 0) 0.0 else if (quanto < 0) -resiste(-quanto, tamanho, elastico) else (1 - 1 / (quanto * elastico / tamanho + 1)) * tamanho
}

/** Uma curva de Bézier de (0,0) a (1,1), para o que segue o dedo em vez do tempo. */
class Curva(private val x1: Double, private val y1: Double, private val x2: Double, private val y2: Double) {
    private fun b(a: Double, c: Double, t: Double) = ((1 - t) * (1 - t) * 3 * a + (1 - t) * 3 * t * c + t * t) * t
    fun em(x: Double): Double {
        if (x <= 0) return 0.0; if (x >= 1) return 1.0
        var de = 0.0; var ate = 1.0
        repeat(24) { val t = (de + ate) / 2; if (b(x1, x2, t) < x) de = t else ate = t }
        return b(y1, y2, (de + ate) / 2)
    }
    companion object { /** A do voltar do Android: responde muito no começo do gesto e vai freando. */ val VOLTAR = Curva(0.0, 0.0, 0.0, 1.0) }
}
